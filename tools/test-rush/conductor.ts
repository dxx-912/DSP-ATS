// The run, stage by stage. The admin bot conducts: it does each admin step through the
// admin screens' actions, or, when you hold the admin seat, waits for you to do it first.
// Later stages (applications, interviews, deliberation, calls) are added to STAGE_PLAN.
import { STAGE_INFO, type Stage } from "@/lib/test-cycles/config";
import { SEAT_LABEL, SEAT_PERSONA, type Seat } from "@/lib/test-rush/config";
import { fromLocalInput } from "@/lib/time";
import * as A from "./bots/admin";
import * as Act from "./bots/active";
import * as Door from "./bots/door";
import { outsiders } from "./bots/outsider";
import * as R from "./bots/rushee";
import { unit } from "./plan";
import { compare, snapshot, type Snapshot } from "./probe";
import { inBatches } from "./setup";
import {
  Stopped, activeBots, check, did, gate, holds, isEnd, problem, runTime, rusheeBots, seatBot, status, wait, waitForPerson, waitUntil, type Bot, type World,
} from "./world";

const la = (wall: string) => fromLocalInput(wall)!;

// What happened, for the checks at the end.
export type Ledger = {
  registered: Set<string>;
  quality: Map<string, number>;
  invited: Map<number, Set<string>>;
  cuts: Map<1 | 2, { by: "bot" | "you"; plan: A.CutPlan | null; pool: string[]; snapshotsCompared: number; changed: number }>;
  emails: Map<1 | 2, { to: string; subject: string; text: string; html: string }[]>;
  exceptions: { round: number; rusheeId: string }[];
  closedLate: { round: number; who: string; reply: string }[];
  seatMissed: string[];
  seatLeft: string[];
  youDid: string[];
  // Who played each seat persona's part in each stage: you, its bot, or nobody in time.
  parts: { key: string; seat: Exclude<Seat, "admin">; by: "you" | "bot" | "missed"; at: number }[];
  stageStarted: Map<string, number>;
  votingOpen: Map<number, { from: number; to?: number }>;
  // Totals per round once voting closes, as actives see them: Round 2 votes are cast knowing Round 1's.
  totals: Map<number, Map<string, number>>;
};

export const ledger: Ledger = {
  registered: new Set(),
  quality: new Map(),
  invited: new Map(),
  cuts: new Map(),
  emails: new Map(),
  exceptions: [],
  totals: new Map(),
  closedLate: [],
  seatMissed: [],
  seatLeft: [],
  youDid: [],
  parts: [],
  stageStarted: new Map(),
  votingOpen: new Map(),
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// A seat is played by its bot unless you hold it. The admin bot is a separate admin and
// is always there.
export const botPlays = (w: World, b: Bot) => !(b.person.key && w.run.seat !== "admin" && b.person.key === `you-${w.run.seat}`);
export const playing = (w: World, bots: Bot[]) => bots.filter((b) => botPlays(w, b));

export const seatOf = (b: Bot): Exclude<Seat, "admin"> | null =>
  b.person.key === SEAT_PERSONA.rushee ? "rushee" : b.person.key === SEAT_PERSONA.active ? "active" : null;

export type Part = {
  // What it is, for the checks: register, access, checkin:1, vote:2 ...
  key: string;
  todo: string | (() => string);
  youDid: string;
  missed: string;
  // Run time by which the person must have done it.
  until: () => number;
  done: () => Promise<boolean>;
  // The bot's way of doing it. It calls mine() right before acting and stops if it is false.
  bot: (mine: () => boolean) => Promise<unknown>;
};

// One persona's part in a stage. Its bot plays it unless you hold its seat. If you leave
// the seat before doing it, the bot does it. If you take the seat before the bot acted, the
// bot steps aside and the run waits for you.
export async function part(w: World, b: Bot, o: Part): Promise<"you" | "bot" | "missed"> {
  const seat = seatOf(b);
  const record = (by: "you" | "bot" | "missed") => {
    if (seat) ledger.parts.push({ key: o.key, seat, by, at: Date.now() });
    return by;
  };
  for (;;) {
    if (seat && holds(w, seat)) {
      const label = typeof o.todo === "string" ? o.todo : o.todo();
      const r = await waitForPerson(w, seat, o.todo, Math.max(0, o.until() - runTime()), o.done);
      if (r === "done") {
        ledger.youDid.push(o.youDid);
        return record("you");
      }
      if (r === "timeout") {
        ledger.seatMissed.push(`${SEAT_LABEL[seat]}: ${o.missed}`);
        return record("missed");
      }
      ledger.seatLeft.push(`${SEAT_LABEL[seat]}: you left the seat before "${label}", so its bot did it`);
      await say(w, `You left the ${seat} seat. Its bot takes over.`);
    }
    // The bot steps aside if you hold the seat now, or held it at any time while it waited:
    // you may have done the part and left again.
    const since = Date.now();
    let yielded = false;
    await o.bot(() => {
      if (seat && (holds(w, seat) || w.seatLog.some((x) => x.seat === seat && x.at >= since))) yielded = true;
      return !yielded;
    });
    if (!yielded) return record("bot");
    if (seat && !holds(w, seat) && (await o.done())) {
      ledger.youDid.push(o.youDid);
      return record("you");
    }
  }
}

export async function guarded<T>(w: World, label: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (isEnd(e)) throw e;
    problem(w, "Errors", `${label} crashed`, e instanceof Error ? `${e.message}\n${e.stack?.split("\n").slice(1, 4).join("\n")}` : String(e));
    return undefined;
  }
}

export async function all(w: World, tasks: Promise<unknown>[]) {
  const r = await Promise.allSettled(tasks);
  const stop = r.find((x) => x.status === "rejected" && x.reason instanceof Stopped) ?? r.find((x) => x.status === "rejected" && isEnd(x.reason));
  if (stop) throw (stop as PromiseRejectedResult).reason;
  for (const x of r) if (x.status === "rejected") problem(w, "Errors", "A bot task crashed", String((x as PromiseRejectedResult).reason));
}

// Moves the test cycle to a stage and its clock. Day by day, the day decides the clock.
export async function setStage(w: World, stage: Stage) {
  const { data } = await w.svc.from("cycles").select("test_config").eq("id", w.cycleId).single();
  const config = { ...((data?.test_config as Record<string, unknown>) ?? {}), stage, now: w.dayClock?.(stage) ?? la(STAGE_INFO[stage].now) };
  const { error } = await w.svc.from("cycles").update({ test_config: config }).eq("id", w.cycleId);
  if (error) throw new Error(`clock: ${error.message}`);
  w.acted.clear();
  w.stage = STAGE_INFO[stage].label;
  ledger.stageStarted.set(stage, Date.now());
  w.stageLog.push({ stage, at: Date.now(), note: STAGE_INFO[stage].label });
  await status(w, { stage, step: STAGE_INFO[stage].label, happening: STAGE_INFO[stage].detail, todo: null, deadline: null });
  console.log(`\n== ${STAGE_INFO[stage].label} (${clock()})`);
}

const clock = () => new Date().toLocaleTimeString("en-US", { hour12: false });
export const say = (w: World, happening: string) => {
  console.log(`   ${clock()} ${happening}`);
  return status(w, { happening });
};

// An admin step. With you in the admin seat it waits for you, up to a deadline, then the
// admin bot does it. Day by day there is no deadline: nothing happens until you do it.
// Returns who did it.
export async function adminStep(w: World, todo: string | (() => string), done: () => Promise<boolean>, act: () => Promise<unknown>, ms = w.timing.adminStep): Promise<"you" | "bot"> {
  if (holds(w, "admin")) {
    const you = await waitForPerson(w, "admin", todo, w.run.mode === "days" ? Infinity : ms, done);
    const label = typeof todo === "string" ? todo : todo();
    if (you === "done" || (await done())) {
      ledger.youDid.push(label);
      return "you";
    }
    if (you === "left") {
      ledger.seatLeft.push(`Admin: you left the seat before "${label}", so the admin bot did it`);
      await say(w, `You left the admin seat, so the admin bot does "${label}".`);
    } else {
      ledger.seatMissed.push(`Admin: ${label}`);
      await say(w, `You did not get to "${label}", so the admin bot did it.`);
    }
  } else {
    await wait(w, w.timing.think);
  }
  await act();
  return "bot";
}

let codeCache: { eventId: string; code: string; at: number } | null = null;
export function sign(w: World, eventId: string): R.Sign {
  return async (fresh = false) => {
    if (!fresh && codeCache?.eventId === eventId && Date.now() - codeCache.at < 1_500) return codeCache.code;
    const code = (await A.readCode(w, eventId)) ?? "";
    codeCache = { eventId, code, at: Date.now() };
    return code;
  };
}

export async function seatRushee(w: World) {
  const b = seatBot(w, "rushee");
  if (!b.rusheeId) await R.loadRusheeId(b).catch(() => undefined);
  if (!b.rusheeId) {
    const { data } = await w.svc.from("rushees").select("id").eq("user_id", b.userId).maybeSingle();
    b.rusheeId = data?.id;
  }
  return b;
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export async function registration(w: World) {
  await setStage(w, "registration");
  await gate(w, "registration opens");
  await adminStep(w, "Open registration on the Cycle screen", () => A.registrationOpen(w), () => A.setRegistration(w, true), w.timing.adminStep / 2);
  check(w, "Registration", "Registration opened", await A.registrationOpen(w));
  const out = await guarded(w, "outsiders", () => outsiders(w));
  const let_in = (out ?? []).filter((o) => !o.refused || o.created || o.allowed);
  check(w, "Accounts", `${out?.length ?? 0} non UCLA or unreserved emails were refused sign in`, Boolean(out?.length) && let_in.length === 0, let_in.map((o) => o.email).join(", ") || undefined);

  const L = w.timing.registration;
  const t0 = runTime();
  await say(w, `Registration is open. ${rusheeBots(w).length - 1} rushees register and ${activeBots(w).length - 1} actives ask for access.`);
  const strangers = w.bots.filter((b) => b.person.role === "stranger");
  const tasks: Promise<unknown>[] = [];
  for (const b of rusheeBots(w)) {
    tasks.push(guarded(w, `${b.person.fullName} registering`, () => part(w, b, {
      key: "register",
      todo: "Register for rush: choose I'm rushing and fill in the form",
      youDid: "Registered for rush",
      missed: "did not register before registration closed",
      until: () => t0 + L,
      done: async () => Boolean((await seatRushee(w)).rusheeId),
      bot: async (mine) => {
        await waitUntil(w, t0 + L * 0.6 * unit(w.seed, "reg", b.person.sort));
        if (!mine()) return;
        if (await R.register(w, b)) {
          ledger.registered.add(b.rusheeId!);
          ledger.quality.set(b.rusheeId!, b.person.rushee!.quality);
          if (b.person.rushee!.quirks.includes("edits_profile")) {
            await waitUntil(w, t0 + L * 0.8);
            await R.editProfile(w, b, true);
          }
        }
      },
    })));
  }
  for (const b of [...activeBots(w), ...strangers]) {
    tasks.push(guarded(w, `${b.person.fullName} asking for access`, () => part(w, b, {
      key: "access",
      todo: "Ask for active access: choose I'm an active",
      youDid: "Asked for active access",
      missed: "did not ask for active access",
      until: () => t0 + L,
      done: async () => Boolean((await w.svc.from("members").select("id").eq("user_id", b.userId).maybeSingle()).data),
      bot: async (mine) => {
        await waitUntil(w, t0 + L * 0.5 * unit(w.seed, "req", b.person.sort));
        if (!mine()) return;
        // Strangers and the first few actives look around while they wait.
        if (await Act.requestAccess(w, b)) {
          if (b.person.role === "stranger" || b.person.sort % 25 === 3) await Act.pendingProbe(w, b);
        }
      },
    })));
  }
  tasks.push(waitUntil(w, t0 + L));
  await all(w, tasks);
  const seatR = await seatRushee(w);
  if (seatR.rusheeId) {
    ledger.registered.add(seatR.rusheeId);
    ledger.quality.set(seatR.rusheeId, 0.5);
  }

  // Approval: the chapter's actives in, the two strangers turned away.
  await gate(w, "approve actives");
  const strangerIds = new Set(strangers.map((b) => b.userId));
  const pendingNow = async () => (await A.members(w)).filter((m) => m.status === "pending");
  const strangerNames = strangers.map((b) => b.person.fullName).join(" and ");
  const who = await adminStep(
    w,
    `Approve the actives on the Members screen. Deny ${strangerNames}, who are not in the chapter.`,
    async () => (await pendingNow()).length === 0,
    async () => {
      const pending = await pendingNow();
      await inBatches(pending, 8, (m) => (strangerIds.has(m.user_id) ? A.revoke(w, m.id) : A.approve(w, m.id)));
    },
  );
  await say(w, "The other admin marks the new initiates and picks the door actives.");
  const members = await A.members(w);
  for (const b of activeBots(w)) {
    const m = members.find((x) => x.user_id === b.userId);
    b.memberId = m?.status === "approved" ? m.id : undefined;
  }
  for (const b of w.bots.filter((x) => x.person.active?.nib && x.memberId)) await A.setNewInitiate(w, b.memberId!);
  for (const b of w.bots.filter((x) => x.person.active?.door && x.memberId)) await A.setDoorActive(w, b.memberId!);
  const approvedBots = activeBots(w).filter((b) => b.memberId).length;
  const askedBots = activeBots(w).filter((b) => b.did.some((d) => d.kind === "request_access" && d.ok)).length;
  check(w, "Members", `Every active who asked was approved (${approvedBots} of ${askedBots})`, who === "you" || approvedBots >= askedBots);
  const approvedIds = new Set(members.filter((m) => m.status === "approved").map((m) => m.user_id));
  const strangersIn = strangers.filter((s) => approvedIds.has(s.userId));
  check(w, "Members", "Nobody outside the chapter was approved", strangersIn.length === 0);
  for (const s of strangersIn) {
    problem(w, "Members", `${s.person.fullName} is not in the chapter but was approved on the Members screen, so they can see rushee data. Revoke them.`);
  }
  // Only a stranger who is still not approved shows whether the database keeps rushee data
  // from members who are not approved. An approved one is allowed to see it.
  for (const s of strangers.filter((x) => !approvedIds.has(x.userId))) {
    await guarded(w, "revoked member probe", () => Act.pendingProbe(w, s));
  }
  if (strangersIn.length === strangers.length && strangers.length) {
    await say(w, "No stranger is left unapproved, so the check that unapproved members see no rushee data did not run.");
  }

  await gate(w, "close registration");
  await adminStep(w, "Close registration on the Cycle screen. Rush starts.", async () => !(await A.registrationOpen(w)), () => A.setRegistration(w, false), w.timing.adminStep / 2);
  const late = w.bots.find((b) => b.person.role === "latecomer");
  if (late) await guarded(w, "latecomer", () => R.register(w, late, { expectOpen: false }));
  const { count } = await w.svc.from("rushees").select("id", { count: "exact", head: true }).eq("cycle_id", w.cycleId);
  check(w, "Registration", `${count} rushees registered, ${ledger.registered.size} by the run's record`, count === ledger.registered.size);
  ledger.invited.set(1, new Set(ledger.registered));
  ledger.invited.set(2, new Set(ledger.registered));
}

// ---------------------------------------------------------------------------
// A live event
// ---------------------------------------------------------------------------

export const ROUND_STAGE: Record<number, Stage> = { 1: "round1", 2: "round2", 3: "round3", 4: "aftermath" };

// Arrivals at an event, from when check-in opens: on time, late after the code changes,
// wrong codes, no selfie, double taps, dropped signal, the door, people who are not
// invited, and a door mistake an admin undoes. Your rushee seat is one of the arrivals.
// Day by day with you as admin, the bots never act as an admin: no code change and no undo,
// and nobody arrives after you close check-in.
export function checkInTasks(w: World, round: number, t0: number, L: number, code: R.Sign): Promise<unknown>[] {
  const event = w.events.get(round)!;
  const invited = ledger.invited.get(round) ?? new Set<string>();
  const at = (f: number) => waitUntil(w, t0 + L * f);
  const youAdmin = w.run.mode === "days" && holds(w, "admin");
  const stillOpen = async () => !youAdmin || (await A.eventState(w, event.id)).checkin_open;
  const tasks: Promise<unknown>[] = [];
  const rushees = rusheeBots(w).filter((b) => b.rusheeId);
  const coming = rushees.filter((b) => {
    const a = b.person.rushee!.attendance;
    return invited.has(b.rusheeId!) && a !== "no_show" && !(a === "misses_r1" && round === 1);
  });
  const doorActive = w.bots.find((b) => b.person.active?.door && b.person.browser && b.memberId) ?? w.bots.find((b) => b.person.active?.door && b.memberId);

  // Arrivals. Late ones come after the code changes. Your rushee seat is one of them.
  for (const b of coming) {
    const late = b.person.rushee!.attendance === "late";
    const f = late ? 0.68 + 0.17 * unit(w.seed, "arrive", round, b.person.sort) : 0.03 + 0.45 * unit(w.seed, "arrive", round, b.person.sort);
    tasks.push(guarded(w, `${b.person.fullName} at ${event.name}`, () => part(w, b, {
      key: `checkin:${round}`,
      todo: () => `Check in to ${event.name} on your portal${round <= 3 ? " with a selfie" : ""}. The code at the door is ${w.doorCode.get(round)}.`,
      youDid: `Checked in to ${event.name}`,
      missed: `no-show at ${event.name}`,
      until: () => t0 + L + w.timing.adminStep,
      done: async () => Boolean(b.rusheeId && (await w.svc.from("check_ins").select("rushee_id").eq("event_id", event.id).eq("rushee_id", b.rusheeId).maybeSingle()).data),
      bot: async (mine) => {
        await at(f);
        if (!mine()) return;
        if (!(await stillOpen())) return void did(w, b, "missed_check_in", true, { round, why: "check-in closed" });
        // Their phone does not work, so the door checks them in by name.
        if (b.person.rushee!.quirks.includes("door") && doorActive) {
          await Door.checkInByName(w, doorActive, event.id, event.name, { id: b.rusheeId!, name: b.person.fullName }, "ok");
          return;
        }
        if (await R.checkIn(w, b, round, code)) {
          if (b.person.browser || unit(w.seed, "look", round, b.person.sort) < 0.1) await R.confirmCheckedIn(w, b, event.name);
        }
      },
    })));
  }
  // Some who are not invited try anyway, on the phone and at the door.
  const outsiders = rushees.filter((b) => !invited.has(b.rusheeId!) && botPlays(w, b));
  for (const b of outsiders.filter((x, i) => i < 3 || x.person.browser)) {
    tasks.push(guarded(w, `${b.person.fullName} trying ${event.name}`, async () => {
      await at(0.3 + 0.2 * unit(w.seed, "out", round, b.person.sort));
      if (!(await stillOpen())) return;
      await R.checkIn(w, b, round, code, { invited: false });
    }));
  }
  if (outsiders.length && doorActive) {
    const b = outsiders[0];
    tasks.push(guarded(w, "door refusal", async () => {
      await at(0.35);
      if (!(await stillOpen())) return;
      await Door.checkInByName(w, doorActive, event.id, event.name, { id: b.rusheeId!, name: b.person.fullName }, "refused");
    }));
  }
  // The door checks in someone by mistake, and an admin undoes it before voting opens.
  if (round === 1 && doorActive && !youAdmin) {
    const wrong = rushees.find((b) => b.person.rushee!.attendance === "no_show" && botPlays(w, b));
    if (wrong) {
      tasks.push(guarded(w, "door mistake", async () => {
        await at(0.12);
        await Door.checkInByName(w, doorActive, event.id, event.name, { id: wrong.rusheeId!, name: wrong.person.fullName }, "ok");
        const undone = await A.undoCheckIn(w, event.id, wrong.rusheeId!);
        did(w, "admin", "undo_check_in", undone, { eventId: event.id, rusheeId: wrong.rusheeId });
      }));
    }
  }
  // The code changes partway through.
  tasks.push(guarded(w, "new code", async () => {
    await at(0.6);
    if (holds(w, "admin")) return;
    await A.newCode(w, event.id);
    w.doorCode.set(round, await code(true));
    await say(w, `The admin changed the code to ${w.doorCode.get(round)}. Late rushees use the new one.`);
  }));

  // Profile edits close when Round 3 starts.
  if (round === 3) {
    for (const b of rushees.filter((x) => x.person.rushee!.quirks.includes("edits_profile") && botPlays(w, x))) {
      tasks.push(guarded(w, "late profile edit", async () => {
        await at(0.2);
        await R.editProfile(w, b, false);
      }));
    }
  }
  return tasks;
}

async function liveEvent(w: World, round: number) {
  const event = w.events.get(round)!;
  await setStage(w, ROUND_STAGE[round]);
  await gate(w, `${event.name} opens`);
  const voting = round <= 3;

  await adminStep(w, `Open check-in for ${event.name} on the Check-in screen`, async () => (await A.eventState(w, event.id)).checkin_open, () => A.setCheckIn(w, event.id, true), w.timing.adminStep / 2);
  const code = sign(w, event.id);
  w.doorCode.set(round, await code(true));
  const L = w.timing.live(round);
  const t0 = runTime();
  const at = (f: number) => waitUntil(w, t0 + L * f);
  await say(w, `${event.name} is live. Check-in is open with code ${w.doorCode.get(round)}.`);

  const tasks = checkInTasks(w, round, t0, L, code);

  // Voting.
  let votingTasks: Promise<unknown> = Promise.resolve();
  if (voting) {
    votingTasks = runVoting(w, round, t0, L);
  }
  tasks.push(at(1));
  await all(w, tasks);
  await gate(w, `close check-in for ${event.name}`);
  await adminStep(w, `Close check-in for ${event.name}`, async () => !(await A.eventState(w, event.id)).checkin_open, () => A.setCheckIn(w, event.id, false), w.timing.adminStep / 2);
  await votingTasks;

  w.played.add(round);
  const { count } = await w.svc.from("check_ins").select("rushee_id", { count: "exact", head: true }).eq("event_id", event.id);
  await say(w, `${event.name} is over. ${count} checked in.`);
}

// How long until the bots are done, for the admin seat's to-do.
export const botsLeft = (w: World, until: number) => {
  const s = Math.round((until - runTime()) / 1000);
  return s > 0 ? `The bots are done in about ${s >= 120 ? `${Math.round(s / 60)} min` : `${s} s`}.` : "The bots are done.";
};

// ---------------------------------------------------------------------------
// Voting
// ---------------------------------------------------------------------------

// Opens voting at `openAt` of the event (a quarter of the way in, or right away day by day),
// the actives vote in their styles, and voting closes. Day by day with you as admin, you
// close it whenever you like, and votes that come after are refused like any late vote.
export async function runVoting(w: World, round: number, t0: number, L: number, { openAt = 0.25 } = {}) {
  const event = w.events.get(round)!;
  const ev = { id: event.id, round, name: event.name };
  const at = (f: number) => waitUntil(w, t0 + L * f);
  const { data: e } = await w.svc.from("events").select("vote_budget").eq("id", event.id).single();
  const budget = e?.vote_budget ?? 3;
  await at(openAt);
  await gate(w, `open voting for ${event.name}`);
  const youAdmin = w.run.mode === "days" && holds(w, "admin");
  await adminStep(w, `Open voting for ${event.name} on the Rounds screen`, async () => (await A.eventState(w, event.id)).voting_state !== "not_started", () => A.openVoting(w, event.id), w.timing.adminStep / 2);
  const opened = runTime();
  ledger.votingOpen.set(round, { from: Date.now() - 1_000 });
  const closeAt = Math.max(t0 + L, opened + L * 0.4);
  const span = closeAt - opened;
  await say(w, `Voting is open for ${event.name}.`);

  // An admin exception: someone who did not check in can still get votes.
  if (round === 2 && !youAdmin) {
    const x = rusheeBots(w).find((b) => b.rusheeId && b.person.rushee!.attendance === "no_show" && !b.person.key);
    if (x && (await A.setException(w, event.id, x.rusheeId!))) ledger.exceptions.push({ round, rusheeId: x.rusheeId! });
  }
  const names = new Map(rusheeBots(w).filter((b) => b.rusheeId).map((b) => [b.rusheeId!, b.person.fullName]));
  // Every approved active but your seat, which plays its part below.
  const actives = activeBots(w).filter((b) => b.memberId && !seatOf(b));
  const someone = () => [...(ledger.invited.get(round) ?? [])][0];

  // Round 2 counts toward Cut 1 with Round 1, whose totals every active has seen.
  const earlier = round === 2 ? ledger.totals.get(1) : undefined;
  const ballotFor = async (b: Bot, salt = "") => Act.pick(w, b, round, await Act.votable(b, ev), ledger.quality, budget, salt, earlier);
  const cast = async (b: Bot, why: string, salt = "") => {
    const ballot = await ballotFor(b, salt);
    if (b.person.browser) return Act.voteOnPhone(w, b, event.id, ballot, names, why);
    const r = await Act.vote(w, b, event.id, ballot, why);
    if (r.status === "closed") ledger.closedLate.push({ round, who: b.person.fullName, reply: r.status });
    else if (r.status !== "saved") problem(w, "Voting", `${b.person.fullName}'s vote in ${event.name} was not saved`, r);
    return r;
  };
  const tasks: Promise<unknown>[] = [];
  let lateTried = false;
  for (const b of actives) {
    const style = b.person.active!.style;
    const u = unit(w.seed, "when", round, b.person.sort);
    const when = (f: number) => waitUntil(w, opened + span * f);
    tasks.push(guarded(w, `${b.person.fullName} voting`, async () => {
      switch (style) {
        case "never":
          return;
        case "early":
          await when(0.02 + 0.1 * u);
          return void (await cast(b, "early"));
        case "changer":
          await when(0.1 + 0.25 * u);
          await cast(b, "first try");
          await when(0.55 + 0.25 * u);
          return void (await cast(b, "changed mind", "again"));
        case "last_second":
          if (!lateTried) {
            // One of them misses the close by a second.
            lateTried = true;
            await waitUntil(w, closeAt);
            while ((await A.eventState(w, event.id)).voting_state === "open") await wait(w, 500);
            await wait(w, 1_000);
            const r = await Act.vote(w, b, event.id, await ballotFor(b), "after close");
            const fine = r.status === "closed" || (r.status === "refused" && /closed/i.test(r.message ?? ""));
            check(w, "Voting", `Round ${round}: a vote one second after close is refused`, fine, JSON.stringify(r).slice(0, 200));
            return;
          }
          await waitUntil(w, closeAt - Math.min(4_000, span * 0.04) - 1_000 * u);
          return void (await cast(b, "last second"));
        case "overspend": {
          await when(0.2 + 0.4 * u);
          const cands = await Act.votable(b, ev);
          if (cands.length) {
            const too = { [cands[0].id]: budget + 1 };
            const r = await Act.vote(w, b, event.id, too, "overspend");
            check(w, "Voting", `Round ${round}: ${budget + 1} votes on a budget of ${budget} is refused`, r.status === "refused" && r.message === "That is more votes than you have this round.", JSON.stringify(r).slice(0, 200));
          }
          return void (await cast(b, "after overspend"));
        }
        case "absent": {
          await when(0.2 + 0.4 * u);
          const here = new Set((await Act.votable(b, ev)).map((c) => c.id));
          const away = [...(ledger.invited.get(round) ?? [])].find((id) => !here.has(id));
          if (away) {
            const r = await Act.vote(w, b, event.id, { [away]: 1 }, "absent rushee");
            check(w, "Voting", `Round ${round}: a vote for someone not checked in is refused`, r.status === "refused" && /can no longer receive votes/.test(r.message ?? ""), JSON.stringify(r).slice(0, 200));
          }
          return void (await cast(b, "after absent"));
        }
        case "peeker":
          await when(0.15 + 0.5 * u);
          await Act.peek(w, b, ev, someone());
          return void (await cast(b, "after peeking"));
        default:
          await when(0.15 + 0.6 * u);
          await Act.browse(w, b, someone());
          return void (await cast(b, "normal"));
      }
    }));
  }
  // The exception: one active gives that person a vote.
  const ex = ledger.exceptions.find((x) => x.round === round);
  const exVoter = actives.find((b) => !b.person.browser && !["never", "last_second"].includes(b.person.active!.style) && botPlays(w, b));
  if (ex && exVoter) {
    tasks.push(guarded(w, "exception vote", async () => {
      await when2(0.85);
      const r = await Act.vote(w, exVoter, event.id, { [ex.rusheeId]: 1 }, "admin exception");
      check(w, "Voting", `Round ${round}: a rushee with an admin exception can receive a vote`, r.status === "saved", JSON.stringify(r).slice(0, 200));
    }));
  }
  function when2(f: number) {
    return waitUntil(w, opened + span * f);
  }
  // Midway, the admin looks at how many have voted. Never a tally.
  tasks.push(guarded(w, "participation", async () => {
    await when2(0.5);
    const p = await A.participation(w, event.id);
    did(w, "admin", "participation", true, { round, voted: p });
  }));

  // The active seat: you if you hold it, else its bot, who votes like a normal active.
  let yours: Promise<unknown> = Promise.resolve();
  const me = seatBot(w, "active");
  if (me.memberId) {
    const u = unit(w.seed, "when", round, me.person.sort);
    yours = guarded(w, "active seat voting", () => part(w, me, {
      key: `vote:${round}`,
      todo: `Vote in ${event.name} on the Vote screen`,
      youDid: `Voted in ${event.name}`,
      missed: `did not vote in ${event.name}`,
      until: () => closeAt + w.timing.adminStep,
      done: async () => {
        const { data } = await w.svc.from("vote_ballots").select("revision").eq("event_id", event.id).eq("voter_member_id", me.memberId!).maybeSingle();
        return (data?.revision ?? 0) > 0;
      },
      bot: async (mine) => {
        await when2(0.15 + 0.6 * u);
        if (!mine()) return;
        await Act.browse(w, me, someone());
        await cast(me, "normal");
      },
    }));
  }

  if (!youAdmin) {
    await waitUntil(w, closeAt);
    if (yours) await yours;
  }
  await gate(w, `close voting for ${event.name}`);
  await adminStep(w, youAdmin ? () => `Close voting for ${event.name} on the Rounds screen when you are ready. ${botsLeft(w, closeAt)}` : `Close voting for ${event.name}`, async () => (await A.eventState(w, event.id)).voting_state === "closed", () => A.closeVoting(w, event.id), w.timing.adminStep / 2);
  ledger.votingOpen.get(round)!.to = Date.now() + 1_000;
  await all(w, tasks);

  // After close, actives see totals only.
  await say(w, `Voting closed for ${event.name}. Actives look at the totals.`);
  ledger.totals.delete(round);
  await inBatches(activeBots(w).filter((b) => b.memberId && botPlays(w, b)), 10, async (b) => {
    const seen = await guarded(w, "totals", () => Act.readTotals(w, b, ev));
    if (seen && !ledger.totals.has(round)) ledger.totals.set(round, new Map(Object.entries(seen)));
  });
  await inBatches(activeBots(w).filter((b) => b.memberId && botPlays(w, b) && b.person.sort % 4 === round % 4), 10, (b) => guarded(w, "cycle scope", () => Act.cycleScope(w, b)));
  for (const b of activeBots(w).filter((x) => x.person.browser && x.memberId && botPlays(w, x)).slice(0, 2)) await guarded(w, "browse after close", () => Act.browse(w, b, someone()));
}

// ---------------------------------------------------------------------------
// Cuts and releases
// ---------------------------------------------------------------------------

function seatForce(w: World, n: 1 | 2, seatId: string | undefined) {
  const force = new Map<string, { advance: boolean; why: string }>();
  if (!seatId || w.run.path === "votes") return force;
  const advance = w.run.path === "bid" || (w.run.path === "cut2" && n === 1);
  force.set(seatId, { advance, why: `your rushee path: ${w.run.path}` });
  return force;
}

async function snapshots(w: World, label: string) {
  const out = new Map<string, Snapshot>();
  const bots = playing(w, rusheeBots(w)).filter((b) => b.rusheeId);
  let n = 0;
  await inBatches(bots, 16, async (b) => {
    const s = await guarded(w, `snapshot for ${b.person.fullName}`, () => snapshot(w, b, label));
    if (s) out.set(b.userId, s);
    if (++n % 40 === 0) await status(w, { happening: `Rushees check what they can see (${label}): ${n} of ${bots.length}` }, false);
  });
  return out;
}

export async function cut(w: World, n: 1 | 2) {
  await setStage(w, n === 1 ? "cut1" : "cut2");
  await gate(w, `Cut ${n}`);
  await say(w, `Before Cut ${n}, every rushee records everything they can reach.`);
  const before = await snapshots(w, `before Cut ${n}`);

  const seat = await seatRushee(w);
  const force = seatForce(w, n, seat.rusheeId);
  const plan = await A.planTheCut(w, n, force);
  const saved = async () => {
    const c = await A.getCut(w, n);
    return Boolean(c && c.revision > 0 && c.cut_decisions.length > 0);
  };
  // Name the seat's rushee as registered (you may have typed another name than the bot's),
  // so an admin knows who to keep in or leave out by hand.
  const { data: named } = await w.svc.from("profiles").select("full_name").eq("user_id", seat.userId).maybeSingle();
  const seatName = named?.full_name ?? seat.person.fullName;
  const forceNote = force.size ? ` Your rushee seat, ${seatName}, ${[...force.values()][0].advance ? "advances" : "is cut"} by your chosen path.` : "";
  const waitNote = w.run.mode === "days" ? " Do not release it yet: the bar says when." : "";
  const by = await adminStep(
    w,
    `Make Cut ${n} on the Cuts screen: set the cutoff, settle any tie by hand, then confirm.${forceNote}${waitNote}`,
    saved,
    async () => {
      if (!plan) return;
      const current = await A.getCut(w, n);
      await A.saveCut(w, n, plan, current?.revision ?? 0);
    },
  );
  const decided = await A.getCut(w, n);
  await say(w, `Cut ${n} is saved (${decided?.cut_decisions.filter((d) => d.advance).length} advance). Nothing is released yet. Every rushee checks again.`);
  // Snooping rushees try on their phones too, while the cut is saved and not released.
  const snoops = playing(w, rusheeBots(w)).filter((b) => b.person.browser && b.rusheeId && b.person.rushee!.quirks.includes("snoop"));
  for (const b of snoops) await guarded(w, `${b.person.fullName} snooping`, () => R.snoopOnPhone(w, b, rusheeBots(w).find((x) => x.rusheeId && x !== b)?.rusheeId));
  const after = await snapshots(w, `after Cut ${n}, before release`);
  // Day by day, you may have released already. Then the snapshots cannot be compared.
  if ((await A.getCut(w, n))?.released_at) {
    await say(w, `Cut ${n} was released before every rushee could check, so this check is skipped.`);
    ledger.cuts.set(n, { by, plan, pool: decided?.cut_decisions.map((d) => d.rushee_id) ?? [], snapshotsCompared: 0, changed: 0 });
    return;
  }
  let changed = 0;
  for (const b of playing(w, rusheeBots(w))) {
    const a = before.get(b.userId);
    const z = after.get(b.userId);
    if (a && z && !compare(w, b, a, z, `after Cut ${n} was saved and before it was released`)) changed++;
  }
  check(w, "Cut before release", `Cut ${n}: ${after.size} rushees saw no change before the release`, changed === 0 && after.size > 0, changed ? `${changed} saw a change` : undefined);
  ledger.cuts.set(n, { by, plan, pool: decided?.cut_decisions.map((d) => d.rushee_id) ?? [], snapshotsCompared: after.size, changed });
}

export async function release(w: World, n: 1 | 2) {
  await setStage(w, n === 1 ? "release1" : "release2");
  await gate(w, `release Cut ${n}`);
  const c0 = await A.getCut(w, n);
  const pool = c0?.cut_decisions.map((d) => d.rushee_id) ?? [];
  const entry = ledger.cuts.get(n);
  if (entry) entry.pool = pool;
  // Emails of earlier releases are removed once read, so a cut released before this step
  // (day by day, by you) still finds all of its own.
  const since = c0?.released_at ? 0 : Date.now() - 1_000;
  await adminStep(w, `Release Cut ${n}: review who sees what, then release`, async () => Boolean((await A.getCut(w, n))?.released_at), () => A.releaseCut(w, n));
  const c = await A.getCut(w, n);
  check(w, "Release", `Cut ${n} was released`, Boolean(c?.released_at));

  // The emails, read from Mailpit right away.
  await say(w, `Cut ${n} is released. Rushees get the Application update email and open their portal.`);
  const suffix = `.${w.code}@dsp.test`;
  let mails: Awaited<ReturnType<typeof w.mail.updatesTo>> = [];
  for (let i = 0; i < 40; i++) {
    mails = (await w.mail.updatesTo(suffix)).filter((m) => new Date(m.Created).getTime() >= since);
    if (mails.length >= pool.length) break;
    await wait(w, 1_500);
  }
  ledger.emails.set(n, mails.map((m) => ({ to: m.To[0]?.Address ?? "", subject: m.Subject, text: m.Text, html: m.HTML })));
  await w.mail.remove(mails.map((m) => m.ID));

  // Every rushee in the cut reads their portal.
  const decision = new Map((c?.cut_decisions ?? []).map((d) => [d.rushee_id, d.advance]));
  const nextRound = n === 1 ? 3 : 4;
  const invited = new Set<string>();
  await inBatches(playing(w, rusheeBots(w)).filter((b) => b.rusheeId && decision.has(b.rusheeId)), 12, (b) =>
    guarded(w, "portal after release", async () => {
      const { status: s, text } = await R.readPortal(w, b, `after release ${n}`);
      const advance = decision.get(b.rusheeId!)!;
      const want = advance ? (n === 1 ? "Invited" : "Application open") : "Not moving forward";
      if (s !== want) problem(w, "Release", `${b.person.fullName}'s portal says "${s}" after Cut ${n}, expected "${want}"`);
      if (advance && !text.includes(w.events.get(nextRound)!.name)) problem(w, "Release", `${b.person.fullName}'s portal does not show the next event`);
      if (!advance && /\bvotes?\b|\btally\b|\branked\b|\bcutoff\b/i.test(text)) problem(w, "Release", `A rushee who is not moving forward sees vote or cut words`, text.slice(0, 200));
      if (s === "Invited" || s === "Application open") invited.add(b.rusheeId!);
      await R.readEmail(w, b, `after release ${n}`);
    }),
  );
  // You, if you hold the rushee seat and were in the cut.
  const seat = await seatRushee(w);
  if (seat.rusheeId && decision.get(seat.rusheeId)) invited.add(seat.rusheeId);
  if (holds(w, "rushee") && seat.rusheeId && decision.has(seat.rusheeId)) {
    await say(w, `Your rushee seat ${decision.get(seat.rusheeId) ? "is moving on" : "is not moving forward"}. Open your portal, and Mailpit for the email.`);
  }
  ledger.invited.set(nextRound, invited);
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

export const STAGE_PLAN: { name: string; run: (w: World) => Promise<void> }[] = [
  { name: "Registration and approval", run: registration },
  { name: "Round 1", run: (w) => liveEvent(w, 1) },
  { name: "Round 2", run: (w) => liveEvent(w, 2) },
  { name: "Cut 1", run: (w) => cut(w, 1) },
  { name: "Release 1", run: (w) => release(w, 1) },
  { name: "Round 3", run: (w) => liveEvent(w, 3) },
  { name: "Cut 2", run: (w) => cut(w, 2) },
  { name: "Release 2", run: (w) => release(w, 2) },
  { name: "Aftermath", run: (w) => liveEvent(w, 4) },
  // Next: applications, interview booking and evaluation, deliberation, calls.
];

export async function conduct(w: World) {
  const ticker = setInterval(() => void status(w, { bots_acted: w.acted.size }, false).catch(() => {}), 2_000);
  try {
    for (const s of STAGE_PLAN) await s.run(w);
  } finally {
    clearInterval(ticker);
  }
}

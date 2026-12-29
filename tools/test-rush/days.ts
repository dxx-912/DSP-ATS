// Day by day. The person picks a seat each day with the view switch, presses Run today to
// play the day's event with the bots, then Next day. The seat is locked for the day by the
// database. Bots play the other two roles, and the other people in the person's own role.
//
// A day with an event plays it in parts, shown on the bar:
//   cut     a cut due before the event: made and released, by you as admin or the admin bot
//   before  check-in opens and rushees arrive (code and selfie in Rounds 1 to 3)
//   during  actives write short notes on rushees they met
//   after   voting opens, actives vote, voting closes
// Aftermath has check-in only. Registration day opens registration, then actives are approved
// and it closes. Bid Interviews have nothing to play yet. Next day stops whatever is left of
// today, has the admin bot close anything still open, and moves the clock to 9 AM.
import { STAGE_INFO, type Stage } from "@/lib/test-cycles/config";
import { SEAT_LABEL, type DayPart } from "@/lib/test-rush/config";
import { fromLocalInput } from "@/lib/time";
import * as A from "./bots/admin";
import * as N from "./bots/notes";
import {
  ROUND_STAGE, adminStep, all, botsLeft, checkInTasks, cut, guarded, ledger, part, playing, registration, release, runVoting, say, seatOf, setStage, sign,
} from "./conductor";
import { unit } from "./plan";
import { snapshot } from "./probe";
import {
  DayOver, activeBots, check, did, holds, problem, readNow, runTime, rusheeBots, seatBot, status, wait, waitUntil, type DayRecord, type World,
} from "./world";

const la = (wall: string) => fromLocalInput(wall)!;
const LA = "America/Los_Angeles";
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: LA });
const nextDate = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + 1)).toISOString().slice(0, 10);
const prettyDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const plus = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

// How long each part lasts, in run time. The person in a seat gets GRACE more to do theirs.
function lengths(quick: boolean) {
  const k = quick ? 0.4 : 1;
  return { registration: 90_000 * k, before: 75_000 * k, notes: 60_000 * k, vote: 75_000 * k, grace: 90_000 * k };
}

// The cut due before an event of this round, if any.
const CUT_BEFORE: Record<number, 1 | 2> = { 3: 1, 4: 2 };

// ---------------------------------------------------------------------------
// The days
// ---------------------------------------------------------------------------

// From the day before Round 1 (registration) to Bid Interviews, one per calendar day in
// Los Angeles. A day can hold no event if an admin moved the dates.
export function planDays(w: World): DayRecord[] {
  const first = w.events.get(1)!;
  const last = w.events.get(5) ?? [...w.events.values()].at(-1)!;
  const end = dateOf(last.starts_at);
  const out: DayRecord[] = [];
  let d = dateOf(plus(first.starts_at, -24 * 60));
  for (let i = 0; i < 30 && d <= end; i++, d = nextDate(d)) {
    const rounds = [...w.events].filter(([, e]) => dateOf(e.starts_at) === d).map(([r]) => r).sort();
    const names = rounds.map((r) => w.events.get(r)!.name);
    const label = `${prettyDate(d)}, ${i === 0 ? "Registration" : names.length ? names.join(" and ") : "no event"}`;
    out.push({ index: i, date: d, label, rounds, seat: null, played: false });
  }
  return out;
}

// The clock only moves forward. Every move is kept for the checks.
const clockMoves: { from: string; to: string; why: string }[] = [];
let now = "";
async function clockTo(w: World, iso: string, why: string) {
  if (now && iso <= now) return;
  clockMoves.push({ from: now, to: iso, why });
  now = iso;
  const { data } = await w.svc.from("cycles").select("test_config").eq("id", w.cycleId).single();
  const { error } = await w.svc.from("cycles").update({ test_config: { ...((data?.test_config as Record<string, unknown>) ?? {}), now: iso } }).eq("id", w.cycleId);
  if (error) throw new Error(`clock: ${error.message}`);
}
export const clockLog = () => clockMoves;

const setPart = (w: World, p: DayPart | null) => status(w, { day_part: p });

function cutDueText(w: World, day: DayRecord) {
  const r = day.rounds.find((x) => CUT_BEFORE[x]);
  if (!r) return null;
  const n = CUT_BEFORE[r];
  if (ledger.cuts.has(n)) return null;
  return `Cut ${n} is due before ${w.events.get(r)!.name}. As admin you make and release it on the admin screens. In any other seat the admin bot does it when you press Run today, before check-in.`;
}

async function showDay(w: World, day: DayRecord, extra: Record<string, unknown> = {}) {
  await status(w, {
    day_index: day.index,
    days_total: w.days!.length,
    day_label: day.label,
    cut_due: cutDueText(w, day),
    stage: day.label,
    ...extra,
  });
  await w.svc.from("test_runs").update({ days: w.days }).eq("id", w.run.id);
}

// ---------------------------------------------------------------------------
// Playing one day
// ---------------------------------------------------------------------------

async function playDay(w: World, day: DayRecord, L: ReturnType<typeof lengths>) {
  day.seat = w.run.day_seat;
  day.startedAt = Date.now();
  w.seatLog.push({ seat: w.run.seat, empty: false, at: Date.now(), stage: day.label });
  w.dayEpoch = w.run.next_day_count;
  w.acted.clear();
  await status(w, { day_state: "running", day_part: null, happening: `Playing ${day.label} with you in the ${SEAT_LABEL[w.run.seat].toLowerCase()} seat.` });
  console.log(`\n== Day ${day.index + 1}: ${day.label}, you are ${w.run.seat}`);
  try {
    if (day.index === 0) {
      await registration(w);
      await clockTo(w, la(`${day.date}T21:00`), "registration closed");
    } else {
      const r = day.rounds.find((x) => x >= 1 && x <= 4);
      if (r) await playEvent(w, day, r, L);
      else if (day.rounds.includes(5)) await say(w, "Bid Interviews are not in the test rush yet. Nothing to play today.");
      else await say(w, "No event today. Nothing to play.");
    }
    day.played = true;
    day.endedAt = Date.now();
    await setPart(w, null);
    await status(w, { day_state: "done", todo: null, deadline: null });
    await say(w, `${day.label} is played. Press Next day when you are ready.`);
  } catch (e) {
    day.endedAt = Date.now();
    if (!(e instanceof DayOver)) throw e;
    day.note = "Next day was pressed before today finished";
    console.log("   Next day was pressed before today finished.");
  } finally {
    w.dayEpoch = undefined;
    await w.svc.from("test_runs").update({ days: w.days }).eq("id", w.run.id);
  }
}

async function playEvent(w: World, day: DayRecord, round: number, L: ReturnType<typeof lengths>) {
  const event = w.events.get(round)!;
  const n = CUT_BEFORE[round];
  if (n && !ledger.cuts.has(n)) {
    await setPart(w, "cut");
    await clockTo(w, la(`${day.date}T09:15`), `Cut ${n}`);
    await cut(w, n);
    await clockTo(w, la(`${day.date}T09:30`), `release ${n}`);
    await release(w, n);
    await status(w, { cut_due: null });
  }

  // Before: check-in.
  await setPart(w, "before");
  await clockTo(w, plus(event.starts_at, 5), `${event.name} starts`);
  await setStage(w, ROUND_STAGE[round]);
  await status(w, { stage: day.label });
  await adminStep(w, `Open check-in for ${event.name} on the Check-in screen`, async () => (await A.eventState(w, event.id)).checkin_open, () => A.setCheckIn(w, event.id, true));
  const code = sign(w, event.id);
  w.doorCode.set(round, await code(true));
  const t0 = runTime();
  await say(w, `${event.name}: check-in is open with code ${w.doorCode.get(round)}. Rushees are arriving.`);
  const arrivals = checkInTasks(w, round, t0, L.before, code);
  const closeCheckIn = () =>
    adminStep(
      w,
      () => `Close check-in for ${event.name} on the Check-in screen once the late arrivals are in. ${botsLeft(w, t0 + L.before)}`,
      async () => !(await A.eventState(w, event.id)).checkin_open,
      () => A.setCheckIn(w, event.id, false),
    );
  if (holds(w, "admin")) {
    await all(w, [...arrivals, closeCheckIn()]);
  } else {
    arrivals.push(waitUntil(w, t0 + L.before));
    await all(w, arrivals);
    await closeCheckIn();
  }
  const { count } = await w.svc.from("check_ins").select("rushee_id", { count: "exact", head: true }).eq("event_id", event.id);
  await say(w, `Check-in for ${event.name} is closed. ${count} checked in.`);
  if (round > 3) {
    w.played.add(round);
    await clockTo(w, plus(event.ends_at, 15), `${event.name} ends`);
    return;
  }

  // During: notes.
  await setPart(w, "during");
  await clockTo(w, plus(event.starts_at, 45), `${event.name}, during`);
  await notesPart(w, round, L);

  // After: voting.
  await setPart(w, "after");
  await clockTo(w, plus(event.ends_at, -30), `${event.name}, voting`);
  await runVoting(w, round, runTime(), L.vote, { openAt: 0 });
  w.played.add(round);
  await clockTo(w, plus(event.ends_at, 15), `${event.name} ends`);
}

// Actives who met rushees at the event write a note or two about them. Your active seat
// is asked to write one, up to a deadline. A few rushees then look for notes, and find none.
async function notesPart(w: World, round: number, L: ReturnType<typeof lengths>) {
  const event = w.events.get(round)!;
  const t0 = runTime();
  await say(w, `${event.name} is on. Actives talk with rushees and write short notes on their profiles.`);
  const reader = activeBots(w).find((b) => b.memberId && !seatOf(b));
  const { data: here } = reader ? await reader.session.q("who checked in", (db) => db.from("check_ins").select("rushee_id").eq("event_id", event.id)) : { data: [] };
  const names = new Map(rusheeBots(w).filter((b) => b.rusheeId).map((b) => [b.rusheeId!, b.person.fullName]));
  const met = (here ?? []).map((c) => ({ id: c.rushee_id, name: names.get(c.rushee_id) ?? "them" }));
  if (!met.length) {
    await say(w, `Nobody checked in to ${event.name}, so there is nobody to write about.`);
    return;
  }
  const at = (f: number) => waitUntil(w, t0 + L.notes * f);
  const writers = activeBots(w).filter((b) => b.memberId && !seatOf(b));
  const tasks: Promise<unknown>[] = [];
  const written: N.Note[] = [];
  writers.forEach((b, i) => {
    const u = unit(w.seed, "notes", round, b.person.sort);
    const count = b.person.active!.style === "never" ? 0 : u < 0.3 ? 0 : u < 0.8 ? 1 : 2;
    for (let k = 0; k < count; k++) {
      const who = met[Math.floor(unit(w.seed, "met", round, b.person.sort, k) * met.length)];
      tasks.push(guarded(w, `${b.person.fullName} writing a note`, async () => {
        await at(0.05 + 0.6 * unit(w.seed, "note-at", round, b.person.sort, k));
        written.push(await N.write(w, b, round, who, N.noteFor(w, b, round, who)));
      }));
    }
    // One active fixes a typo in their note, one takes theirs back, one tries someone else's.
    if (i === 0) tasks.push(guarded(w, "note edit", async () => {
      await at(0.1);
      const note = await N.write(w, b, round, met[0], N.noteFor(w, b, round, met[0], "draft"));
      await at(0.75);
      if (note.id) await N.edit(w, b, note, `${note.body} Would like to see them at the next event.`);
    }));
    if (i === 1) tasks.push(guarded(w, "note delete", async () => {
      await at(0.15);
      const who = met[met.length - 1];
      const note = await N.write(w, b, round, who, N.noteFor(w, b, round, who, "dup"));
      await at(0.7);
      if (note.id) await N.remove(w, b, note);
    }));
  });
  // The active seat: you, or its bot.
  const me = seatBot(w, "active");
  let mine: Promise<unknown> = Promise.resolve();
  if (me.memberId) {
    const before = await myComments(w, me.memberId);
    mine = guarded(w, "active seat note", () => part(w, me, {
      key: `note:${round}`,
      todo: `Write a short note on someone you met at ${event.name}: open their profile from Rushees and add a comment.`,
      youDid: `Wrote a note at ${event.name}`,
      missed: `no note at ${event.name}`,
      until: () => t0 + L.notes + L.grace,
      done: async () => (await myComments(w, me.memberId!)) > before,
      bot: async (ok) => {
        await at(0.3 + 0.4 * unit(w.seed, "me-note", round));
        if (!ok()) return;
        const who = met[Math.floor(unit(w.seed, "me-met", round) * met.length)];
        written.push(await N.write(w, me, round, who, N.noteFor(w, me, round, who)));
      },
    }));
  }
  tasks.push(at(1));
  await all(w, [...tasks, mine]);

  // Another active sees a note on the profile, and cannot change it.
  const shown = written.find((x) => x.id && !x.deleted);
  const other = writers.find((b) => shown && b.person.local !== shown.by && !b.person.browser);
  if (shown && other) {
    const author = w.bots.find((b) => b.person.local === shown.by)!;
    await guarded(w, "note on profile", () => N.seeOnProfile(w, other, shown, author.person.fullName));
    await guarded(w, "someone else's note", () => N.tryOthers(w, other, shown));
  }
  // Rushees look for notes about them. There must be none, by any route.
  const lookers = playing(w, rusheeBots(w)).filter((b) => b.rusheeId && unit(w.seed, "look-notes", round, b.person.sort) < 0.25).slice(0, 4);
  for (const b of lookers) await guarded(w, `${b.person.fullName} looking for notes`, () => snapshot(w, b, `after notes at ${event.name}`));
  const kept = written.filter((x) => x.id && !x.deleted).length;
  await say(w, `${kept} notes written at ${event.name}.`);
}

async function myComments(w: World, memberId: string) {
  const { count } = await w.svc.from("comments").select("id", { count: "exact", head: true }).eq("author_member_id", memberId).is("deleted_at", null);
  return count ?? 0;
}

// ---------------------------------------------------------------------------
// Next day and pressing Run today twice
// ---------------------------------------------------------------------------

// Closes whatever is still open, as the admin bot, then moves to 9 AM the next day.
async function nextDay(w: World, from: DayRecord): Promise<DayRecord | null> {
  const to = w.days![from.index + 1];
  if (!to) {
    await status(w, { day_state: from.played ? "done" : "ready" });
    return null;
  }
  await status(w, { day_state: "moving", day_part: null, todo: null, deadline: null, happening: `Moving to ${to.label}. The admin bot closes anything still open.` });
  const closed: string[] = [];
  if (await A.registrationOpen(w)) {
    await A.setRegistration(w, false);
    closed.push("registration");
  }
  for (const [, e] of w.events) {
    const s = await A.eventState(w, e.id);
    if (s.checkin_open) {
      await A.setCheckIn(w, e.id, false);
      closed.push(`${e.name} check-in`);
    }
    if (s.voting_state === "open") {
      await A.closeVoting(w, e.id);
      closed.push(`${e.name} voting`);
    }
  }
  if (closed.length) did(w, "admin", "next_day_close", true, { closed });
  const before = now;
  await clockTo(w, la(`${to.date}T09:00`), "next day");
  check(w, "Days", `Next day to ${to.label}: the clock moved forward to 9 AM (${before.slice(0, 16)} to ${now.slice(0, 16)})`, now > before && now === la(`${to.date}T09:00`));
  // Nothing is cut or released here. Say if a cut is due.
  await w.svc.from("test_runs").update({ day_seat: null, day_state: "pick", day_part: null }).eq("id", w.run.id);
  await showDay(w, to, {
    happening: `It is 9 AM on ${to.label}.${closed.length ? ` Closed: ${closed.join(", ")}.` : ""} Pick your seat for today.`,
    todo: null,
    deadline: null,
  });
  console.log(`\n== Next day: ${to.label}${closed.length ? `, closed ${closed.join(", ")}` : ""}`);
  return to;
}

// Run today on a day already played: nothing new may appear.
async function counts(w: World) {
  const eventIds = [...w.events.values()].map((e) => e.id);
  const { data: rushees } = await w.svc.from("rushees").select("id").eq("cycle_id", w.cycleId);
  const ids = (rushees ?? []).map((r) => r.id);
  const [c, v, n, k] = await Promise.all([
    w.svc.from("check_ins").select("rushee_id", { count: "exact", head: true }).in("event_id", eventIds),
    w.svc.from("vote_ballots").select("revision").in("event_id", eventIds),
    w.svc.from("comments").select("id", { count: "exact", head: true }).in("rushee_id", ids),
    w.svc.from("cuts").select("revision, released_at").eq("cycle_id", w.cycleId),
  ]);
  return {
    "check-ins": c.count ?? 0,
    "vote saves": (v.data ?? []).reduce((a, b) => a + b.revision, 0),
    notes: n.count ?? 0,
    "cut changes": (k.data ?? []).reduce((a, b) => a + b.revision + (b.released_at ? 1 : 0), 0),
    rushees: ids.length,
  };
}

async function repeat(w: World, day: DayRecord) {
  await say(w, `${day.label} is already played. Run today again adds nothing. Checking...`);
  const a = await counts(w);
  await wait(w, 5_000);
  const b = await counts(w);
  const added = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v - a[k as keyof typeof a]]).filter(([, d]) => d !== 0));
  (day.repeats ??= []).push({ at: Date.now(), added });
  check(w, "Days", `Run today a second time on ${day.label} added nothing`, Object.keys(added).length === 0, JSON.stringify(added));
  await say(w, `${day.label} is already played, and pressing Run today again added nothing. Press Next day.`);
}

// ---------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------

export async function playDays(w: World, quick: boolean) {
  const L = lengths(quick);
  w.timing = { ...w.timing, registration: L.registration, live: () => L.before, adminStep: L.grace, think: quick ? 1_000 : 2_000 };
  w.days = planDays(w);
  w.dayClock = () => now;
  let day = w.days[0];
  await clockTo(w, la(`${day.date}T09:00`), "start");
  const { data: cfg } = await w.svc.from("cycles").select("test_config").eq("id", w.cycleId).single();
  await w.svc.from("cycles").update({ test_config: { ...((cfg?.test_config as Record<string, unknown>) ?? {}), stage: "registration" satisfies Stage } }).eq("id", w.cycleId);
  await readNow(w);
  await showDay(w, day, {
    day_state: w.run.day_seat ? "ready" : "pick",
    happening: `It is 9 AM on ${day.label}. ${STAGE_INFO.registration.detail.split(". ").slice(1).join(". ")}`,
  });
  let seenRun = w.run.run_today_count;
  let seenNext = w.run.next_day_count;
  const ticker = setInterval(() => void status(w, { bots_acted: w.acted.size }, false).catch(() => {}), 2_000);
  try {
    for (;;) {
      await readNow(w);
      if (w.run.next_day_count !== seenNext) {
        seenNext = w.run.next_day_count;
        const to = await nextDay(w, day);
        if (to) day = to;
        continue;
      }
      if (w.run.run_today_count !== seenRun) {
        seenRun = w.run.run_today_count;
        if (!w.run.day_seat) problem(w, "Days", "Run today started without a seat");
        else if (day.played || day.startedAt) await guarded(w, "Run today again", () => repeat(w, day));
        else await playDay(w, day, L);
        // A Next day pressed while the day played is handled on the next turn.
        continue;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  } finally {
    clearInterval(ticker);
  }
}

// Bots never act for you: on each day you played, your seat's persona and, as admin, the
// admin bot's admin actions stay untouched between Run today and the end of the day.
export function checkDays(w: World) {
  const ADMIN_ACTS = new Set(["saveCycle", "approve", "revoke", "setCheckInOpen", "newCode", "openVoting", "closeVoting", "setException", "undoCheckIn", "saveCut", "releaseCut", "cut_plan"]);
  for (const d of w.days ?? []) {
    if (!d.seat || !d.startedAt) continue;
    const end = d.endedAt ?? Date.now();
    const inDay = (at: number) => at >= d.startedAt! && at <= end;
    if (d.seat === "admin") {
      const acts = w.admin.did.filter((x) => inDay(x.at) && ADMIN_ACTS.has(x.kind));
      check(w, "Days", `${d.label}: you were admin, and the admin bot opened, closed, cut and released nothing`, acts.length === 0, acts.map((x) => x.kind).join(", "));
    } else {
      const bot = seatBot(w, d.seat);
      const acts = bot.did.filter((x) => inDay(x.at) && x.kind !== "sign_up");
      check(w, "Days", `${d.label}: you were ${d.seat}, and no bot acted as your ${d.seat}`, acts.length === 0, acts.map((x) => x.kind).join(", "));
    }
  }
  const backwards = clockMoves.filter((m) => m.from && m.to <= m.from).length;
  check(w, "Days", `The cycle's clock only moved forward (${clockMoves.length} moves)`, backwards === 0);
}

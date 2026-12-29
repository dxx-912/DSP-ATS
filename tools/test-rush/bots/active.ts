// An active bot: asks for access, waits for approval, votes, browses and reads totals.
// Votes go through /api/votes, the route the vote screen uses.
import { randomUUID } from "node:crypto";
import { CUTS } from "@/lib/data/cuts";
import { unit } from "../plan";
import { did, problem, saw, type Bot, type World } from "../world";
import * as phone from "./browser";

export type Ballot = Record<string, number>;
type Reply = { status: "saved" | "stale" | "closed" | "refused"; revision?: number; saveId?: string | null; votes?: Ballot; message?: string };

// What each active has saved, per event: the record compared with the database at the end.
export const ballots = new Map<string, { revision: number; votes: Ballot }>();
const key = (b: Bot, eventId: string) => `${b.userId}:${eventId}`;

export async function requestAccess(w: World, b: Bot) {
  if (b.person.browser) {
    const ok = await phone.requestAccess(w, b);
    did(w, b, "request_access", ok, { via: "browser" });
    return ok;
  }
  const ref = w.actions.get("app/welcome/active/actions.ts", "requestAccess");
  const fd = new FormData();
  fd.set("fullName", b.person.fullName);
  const r = await b.session.action<{ error?: string }>("requestAccess", ref, [{}, fd]);
  const ok = r.redirect === "/pending";
  did(w, b, "request_access", ok, { redirect: r.redirect, error: r.value?.error });
  if (!ok) problem(w, "Members", `${b.person.fullName} could not ask for active access`, r.value ?? r.redirect);
  return ok;
}

// A member who is not approved (pending or revoked) sees their own status and no rushee data, anywhere.
export async function pendingProbe(w: World, b: Bot) {
  const tables = ["rushees", "rushee_pipeline", "rushee_releases", "check_ins", "votes", "cuts", "cut_decisions", "door_actives"] as const;
  const leaks: string[] = [];
  for (const t of tables) {
    const { data } = await b.session.q(`pending reads ${t}`, (db) => db.from(t).select("*").limit(5));
    if (data && data.length) leaks.push(t);
  }
  const { data: profiles } = await b.session.q("pending reads profiles", (db) => db.from("profiles").select("user_id"));
  if ((profiles ?? []).some((p) => p.user_id !== b.userId)) leaks.push("profiles");
  // Pages stream, so a refused page can still answer 200 and redirect from inside the
  // stream. What matters is whether any rushee shows up in it.
  const names = w.bots.filter((x) => x.person.role === "rushee" && x.rusheeId).map((x) => x.person.fullName);
  const pages: Record<string, string | null> = {};
  for (const p of ["/rushees", "/vote", "/home", "/door"]) {
    const page = await b.session.page("pending page", p);
    const shown = names.filter((n) => page.html.includes(n));
    pages[p] = page.status === 200 ? `200, ${shown.length} rushee names` : page.location;
    if (shown.length) leaks.push(`page ${p} showed ${shown.length} rushees`);
  }
  const pending = await b.session.page("pending", "/pending");
  saw(w, b, "pending_probe", { leaks, pages, pendingPage: pending.status === 200 && /pending|approv/i.test(pending.text) });
  if (leaks.length) problem(w, "Members", `A member who is not approved could read rushee data: ${leaks.join(", ")}`);
  return leaks.length === 0;
}

export async function loadMemberId(b: Bot) {
  const { data } = await b.session.db.from("members").select("id, status").eq("user_id", b.userId).maybeSingle();
  b.memberId = data?.status === "approved" ? data.id : undefined;
  return b.memberId;
}

// Who can receive votes right now, by the same rule as the vote screen.
export async function votable(b: Bot, event: { id: string; round: number }) {
  const [{ data: rushees }, { data: here }] = await Promise.all([
    b.session.q("vote screen rushees", (db) => db.from("rushees").select("id, profiles(full_name), rushee_pipeline(internal_status, cut_after_round, votable_overrides)")),
    b.session.q("vote screen check-ins", (db) => db.from("check_ins").select("rushee_id").eq("event_id", event.id)),
  ]);
  const inRoom = new Set((here ?? []).map((c) => c.rushee_id));
  return (rushees ?? [])
    .filter((r) => {
      const p = r.rushee_pipeline;
      const inRound = p && (p.internal_status !== "cut" || (p.cut_after_round ?? 0) >= event.round);
      return inRound && (inRoom.has(r.id) || p.votable_overrides.includes(event.id));
    })
    .map((r) => ({ id: r.id, name: r.profiles?.full_name ?? "" }));
}

// How many advance after a voting round: Rounds 1 and 2 feed Cut 1, Round 3 feeds Cut 2.
export const advanceAfter = (round: number) => (round <= 2 ? CUTS[1].suggested : CUTS[2].suggested);

// Who this active votes for. Like a real active, they only vote for people they talked to
// that night: a handful of the room, more often the strong ones, who stand out. Among those
// they go by how strong each one is plus their own taste. They know about how many advance
// (90 at Cut 1, 40 at Cut 2), so with a wide cut they spread their votes more than they stack them.
// `earlier` is the totals of an earlier round that counts toward the same cut (Round 1 when
// voting in Round 2): someone near the top of it is safe, so the active helps someone they
// liked who is outside the line instead.
export function pick(w: World, b: Bot, round: number, candidates: { id: string; name: string }[], quality: Map<string, number>, budget: number, salt = "", earlier?: Map<string, number>): Ballot {
  if (!candidates.length) return {};
  const target = advanceAfter(round);
  const standing = new Map([...(earlier ?? [])].filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]).map(([id], i) => [id, i]));
  const nudge = (id: string) => {
    if (!earlier?.size) return 0;
    const at = standing.get(id);
    if (at !== undefined && at < target / 3) return -0.4;
    return at === undefined || at >= target ? 0.1 : 0;
  };
  const q = (id: string) => quality.get(id) ?? 0.3;
  // Whom they met does not change when they change their mind (salt), only how they weigh them.
  const social = 7 + 8 * unit(w.seed, "social", b.person.sort);
  const met = candidates.filter((c) => unit(w.seed, "met", round, b.person.sort, c.id) < (social / candidates.length) * (0.75 + 0.5 * q(c.id)));
  if (met.length < budget) {
    const rest = candidates.filter((c) => !met.includes(c)).sort((x, y) => unit(w.seed, "met", round, b.person.sort, x.id) - unit(w.seed, "met", round, b.person.sort, y.id));
    met.push(...rest.slice(0, budget - met.length));
  }
  const ranked = met
    .map((c) => ({ ...c, score: q(c.id) + nudge(c.id) + (unit(w.seed, "taste", b.person.sort, c.id, salt) - 0.5) * 0.9 }))
    .sort((a, b2) => b2.score - a.score);
  // The wider the cut, the more they spread: about half the room advances, so most give 1, 1, 1.
  const spread = Math.min(0.85, Math.max(0.4, (target / candidates.length) * 1.7));
  const u = unit(w.seed, "split", round, b.person.sort, salt);
  const split = u < spread ? Array.from({ length: budget }, () => 1) : u < spread + (1 - spread) * 0.7 ? [budget - 1, 1] : [budget];
  const ballot: Ballot = {};
  split.forEach((n, i) => {
    if (ranked[i] && n > 0) ballot[ranked[i].id] = n;
  });
  return ballot;
}

export async function vote(w: World, b: Bot, eventId: string, votes: Ballot, why: string): Promise<Reply> {
  const k = key(b, eventId);
  const mine = ballots.get(k) ?? { revision: 0, votes: {} };
  const body = {
    eventId,
    voter: b.memberId,
    votes: Object.entries(votes).map(([rushee_id, count]) => ({ rushee_id, count })),
    revision: mine.revision,
    saveId: randomUUID(),
  };
  const res = await b.session.post<Reply>("votes", "/api/votes", body);
  const reply: Reply = res.body ?? { status: "refused", message: `HTTP ${res.status}` };
  if (reply.status !== "refused" && reply.revision !== undefined) ballots.set(k, { revision: reply.revision, votes: reply.votes ?? {} });
  did(w, b, "vote", reply.status === "saved", { eventId, why, sent: votes, reply: reply.status, message: reply.message, stored: reply.votes });
  return reply;
}

// Through the vote screen on a phone, by tapping.
export async function voteOnPhone(w: World, b: Bot, eventId: string, votes: Ballot, names: Map<string, string>, why: string) {
  const r = await phone.vote(w, b, votes, names);
  // Read back what the database stored, as this active.
  const { data } = await b.session.db.from("votes").select("rushee_id, count").eq("event_id", eventId);
  const { data: ballot } = await b.session.db.from("vote_ballots").select("revision").eq("event_id", eventId).maybeSingle();
  const stored = Object.fromEntries((data ?? []).map((v) => [v.rushee_id, v.count]));
  ballots.set(key(b, eventId), { revision: ballot?.revision ?? 0, votes: stored });
  did(w, b, "vote", r.phase === "saved", { eventId, why, sent: votes, reply: r.phase, via: "browser", stored, shown: r.used });
  return r;
}

export const savedBallot = (b: Bot, eventId: string) => ballots.get(key(b, eventId));

// Whether a page shows a vote total on the row of one event. The profile's attendance list
// reads "Meet the Chapter Checked in ... 3 votes Social Night ...", so the text is cut at
// each event name and only that event's own piece is looked at.
export function totalShownFor(text: string, name: string, allNames: string[]) {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const section = text.split(/Attendance and votes/)[1] ?? "";
  const pieces = section.split(new RegExp(`(?=${allNames.map(esc).join("|")})`));
  return pieces.some((p) => p.startsWith(name) && /(?<!of )\b\d+ votes?\b(?! used)/.test(p));
}

// Tries to see totals while voting is open. There must be none, on any route.
export async function peek(w: World, b: Bot, event: { id: string; name: string }, someone: string | undefined) {
  const tallies = await b.session.q("open tallies", (db) => db.rpc("event_tallies", { p_event_id: event.id }));
  const part = await b.session.q("open participation", (db) => db.rpc("event_participation", { p_event_id: event.id }));
  const otherVotes = await b.session.q("other votes", (db) => db.from("votes").select("voter_member_id").neq("voter_member_id", b.memberId ?? ""));
  let pageText = "";
  let profileText = "";
  if (b.person.browser) {
    pageText = await phone.screen(w, b, "/vote");
    if (someone) profileText = await phone.screen(w, b, `/rushees/${someone}`);
  } else {
    pageText = (await b.session.page("vote", "/vote")).text;
    if (someone) profileText = (await b.session.page("profile", `/rushees/${someone}`)).text;
  }
  const leaks: string[] = [];
  if ((tallies.data ?? []).length) leaks.push("event_tallies returned totals");
  if ((part.data ?? []).length) leaks.push("event_participation answered an active");
  if ((otherVotes.data ?? []).length) leaks.push("read other actives' votes");
  if (/Vote totals(?! show)/.test(pageText) || !/Voting is open/.test(pageText)) leaks.push("vote screen showed totals or no open round");
  if (profileText && totalShownFor(profileText, event.name, [...w.events.values()].map((e) => e.name))) leaks.push("profile showed a total for the open round");
  saw(w, b, "peek_open_tallies", { event: event.name, leaks });
  if (leaks.length) problem(w, "Voting", `An active saw a tally while voting was open: ${leaks.join("; ")}`);
}

// Actives see the active cycle only: no rushee, event, check-in or cycle from any other.
export async function cycleScope(w: World, b: Bot) {
  const db = b.session.db;
  const [rushees, events, cycles, checkIns] = await Promise.all([
    b.session.q("scope rushees", (d) => d.from("rushees").select("id").neq("cycle_id", w.cycleId).limit(5)),
    b.session.q("scope events", (d) => d.from("events").select("id").neq("cycle_id", w.cycleId).limit(5)),
    b.session.q("scope cycles", (d) => d.from("cycles").select("id").neq("id", w.cycleId).limit(5)),
    db.from("check_ins").select("event_id, events!inner(cycle_id)").neq("events.cycle_id", w.cycleId).limit(5),
  ]);
  const foreign = { rushees: rushees.data?.length ?? 0, events: events.data?.length ?? 0, cycles: cycles.data?.length ?? 0, check_ins: checkIns.data?.length ?? 0 };
  const leaks = Object.entries(foreign).filter(([, n]) => n > 0).map(([t]) => t);
  saw(w, b, "cycle_scope", { foreign, leaks });
  if (leaks.length) problem(w, "Active access", `${b.person.fullName} could read another cycle's ${leaks.join(", ")}`);
}

// Totals after close: what this active saw, compared with the database at the end.
export async function readTotals(w: World, b: Bot, event: { id: string; round: number }) {
  const { data, error } = await b.session.q("totals", (db) => db.rpc("event_tallies", { p_event_id: event.id }));
  const totals = Object.fromEntries((data ?? []).map((t) => [t.rushee_id, t.total]));
  saw(w, b, "totals", { eventId: event.id, round: event.round, totals, error: error?.message });
  return totals;
}

// The gallery and one profile: what an active browses during a round.
export async function browse(w: World, b: Bot, someone: string | undefined) {
  if (b.person.browser) {
    const gallery = await phone.screen(w, b, "/rushees");
    const profile = someone ? await phone.screen(w, b, `/rushees/${someone}`) : "";
    saw(w, b, "browse", { gallery: gallery.slice(0, 4000), profile: profile.slice(0, 2000), via: "browser" });
    return { gallery, profile };
  }
  const gallery = await b.session.page("gallery", "/rushees");
  const profile = someone ? await b.session.page("profile", `/rushees/${someone}`) : null;
  saw(w, b, "browse", { gallery: gallery.text.slice(0, 4000), profile: profile?.text.slice(0, 2000) ?? "", status: [gallery.status, profile?.status] });
  return { gallery: gallery.text, profile: profile?.text ?? "" };
}

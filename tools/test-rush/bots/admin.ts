// The admin bot. Every choice comes from what the admin screens show, and every change goes
// through the same server actions those screens call. Nothing is written directly.
import { byScore, planCut } from "@/lib/cuts";
import { CUTS } from "@/lib/data/cuts";
import { unit } from "../plan";
import { did, problem, saw, type World } from "../world";

type Result = { error?: string; savedAt?: number };

async function act(w: World, name: string, file: string, args: unknown[], page?: string) {
  const ref = w.actions.get(file, name);
  const r = await w.admin.session.action<Result | undefined>(name, ref, args, { page });
  const error = r.value?.error;
  did(w, "admin", name, !error, { args: args.filter((a) => typeof a !== "object"), error });
  if (error) problem(w, "Admin", `Admin bot: ${name} was refused`, error);
  return !error;
}

export async function setRegistration(w: World, open: boolean) {
  const { data } = await w.admin.session.db.from("cycles").select("id, name").eq("id", w.cycleId).single();
  const fd = new FormData();
  fd.set("id", w.cycleId);
  fd.set("name", data!.name);
  if (open) fd.set("registration_open", "on");
  return act(w, "saveCycle", "app/admin/cycle/actions.ts", [{}, fd]);
}

export async function registrationOpen(w: World) {
  const { data } = await w.admin.session.db.from("cycles").select("registration_open").eq("id", w.cycleId).single();
  return Boolean(data?.registration_open);
}

// The Members screen, as the admin sees it in admin view of the run's cycle.
export async function members(w: World) {
  const { data } = await w.admin.session.db
    .from("members")
    .select("id, user_id, status, is_new_initiate, profiles!inner(full_name, test_personas!inner(cycle_id))")
    .eq("profiles.test_personas.cycle_id", w.cycleId);
  return data ?? [];
}

const M = "app/admin/members/actions.ts";
export const approve = (w: World, memberId: string) => act(w, "approve", M, [memberId]);
export const revoke = (w: World, memberId: string) => act(w, "revoke", M, [memberId]);
export const setNewInitiate = (w: World, memberId: string) => act(w, "setNewInitiate", M, [memberId, true]);

const C = "app/admin/check-in/actions.ts";
export const setDoorActive = (w: World, memberId: string) => act(w, "setDoorActive", C, [memberId, true]);
export const setCheckIn = (w: World, eventId: string, open: boolean) => act(w, "setCheckInOpen", C, [eventId, open]);
export const newCode = (w: World, eventId: string) => act(w, "newCode", C, [eventId]);

export async function readCode(w: World, eventId: string) {
  const { data } = await w.admin.session.q("check-in code", (db) => db.rpc("get_check_in_code", { p_event_id: eventId }));
  return data ?? null;
}

const R = "app/admin/rounds/actions.ts";
export const openVoting = (w: World, eventId: string) => act(w, "openVoting", R, [eventId]);
export const closeVoting = (w: World, eventId: string) => act(w, "closeVoting", R, [eventId]);
export const setException = (w: World, eventId: string, rusheeId: string) => act(w, "setException", R, [eventId, rusheeId, true]);
export const undoCheckIn = (w: World, eventId: string, rusheeId: string) => act(w, "undoCheckIn", "app/door/actions.ts", [eventId, rusheeId]);

export async function eventState(w: World, eventId: string) {
  const { data } = await w.admin.session.db.from("events").select("checkin_open, voting_state").eq("id", eventId).single();
  return data!;
}

// While voting is open an admin sees only how many have voted.
export async function participation(w: World, eventId: string) {
  const { data } = await w.admin.session.q("participation", (db) => db.rpc("event_participation", { p_event_id: eventId }));
  const tallies = await w.admin.session.q("admin open tallies", (db) => db.rpc("event_tallies", { p_event_id: eventId }));
  if ((tallies.data ?? []).length) problem(w, "Voting", "An admin saw totals while voting was open");
  // Votes are anonymous to admins too. The admin bot never votes, so it must see none.
  const rows = await w.admin.session.q("admin reads votes", (db) => db.from("votes").select("voter_member_id").limit(5));
  if ((rows.data ?? []).length) problem(w, "Voting", "An admin could read individual votes");
  return data?.[0] ?? null;
}

// ---------------------------------------------------------------------------
// Cuts
// ---------------------------------------------------------------------------

export type CutPlan = {
  advance: string[];
  byHand: string[];
  ties: { score: number; ids: string[]; chosen: string[] }[];
  forced: { id: string; advance: boolean; why: string }[];
  cutoff: number;
  pool: number;
};

export async function getCut(w: World, n: 1 | 2) {
  const { data } = await w.admin.session.db.from("cuts").select("id, revision, released_at, cut_decisions(rushee_id, advance, by_hand)").eq("cycle_id", w.cycleId).eq("cut_number", n).maybeSingle();
  return data;
}

// Ranks the cut board like the cut screen does, sets the cutoff and settles any tie by
// hand: more rounds attended first, then the admin's own pick. `force` is the rushee seat's
// path, which the cut has to follow.
export async function planTheCut(w: World, n: 1 | 2, force: Map<string, { advance: boolean; why: string }>): Promise<CutPlan | null> {
  const { data: board, error } = await w.admin.session.q(`cut ${n} board`, (db) => db.rpc("cut_board", { p_cut: n }));
  if (error || !board) {
    problem(w, "Cuts", `The Cut ${n} board would not load`, error?.message);
    return null;
  }
  const { data: names } = await w.admin.session.db.from("rushees").select("id, profiles(full_name)").eq("cycle_id", w.cycleId);
  const nameOf = new Map((names ?? []).map((r) => [r.id, r.profiles?.full_name ?? ""]));
  const rows = board
    .map((b) => ({ id: b.rushee_id, score: b.score, attended: b.attended.length, name: nameOf.get(b.rushee_id) ?? "" }))
    .sort((a, b) => byScore(a, b) || a.name.localeCompare(b.name));
  saw(w, "admin", "cut_board", { cut: n, rows: rows.map((r) => [r.id, r.score]) });
  // The same share as the screen's suggestion: 90 of 200 at Cut 1, 40 of about 90 at Cut 2.
  const share = n === 1 ? CUTS[1].suggested / 200 : CUTS[2].suggested / 90;
  const cutoff = Math.max(1, Math.min(rows.length - 1, Math.round(rows.length * share)));
  const byHand = new Map<string, boolean>();
  for (const [id, f] of force) if (rows.some((r) => r.id === id)) byHand.set(id, f.advance);

  const ties: CutPlan["ties"] = [];
  const plan0 = planCut(rows, cutoff, byHand);
  if (plan0.undecided > 0) {
    const tied = plan0.rows.filter((r) => r.choice === "undecided").map((r) => r.row);
    const slots = cutoff - plan0.in;
    const order = [...tied].sort((a, b) => b.attended - a.attended || unit(w.seed, "tie", n, a.id) - unit(w.seed, "tie", n, b.id));
    const chosen = order.slice(0, Math.max(0, slots)).map((r) => r.id);
    for (const r of order) byHand.set(r.id, chosen.includes(r.id));
    ties.push({ score: plan0.tie!, ids: tied.map((r) => r.id), chosen });
  }
  const plan = planCut(rows, cutoff, byHand);
  if (plan.undecided) problem(w, "Cuts", `Cut ${n} still had ${plan.undecided} undecided after settling the tie`);
  return {
    advance: plan.rows.filter((r) => r.choice === "in").map((r) => r.row.id),
    byHand: [...byHand.keys()],
    ties,
    forced: [...force].filter(([id]) => rows.some((r) => r.id === id)).map(([id, f]) => ({ id, ...f })),
    cutoff,
    pool: rows.length,
  };
}

export async function saveCut(w: World, n: 1 | 2, plan: CutPlan, revision: number) {
  const ok = await act(w, "saveCut", "app/admin/cuts/actions.ts", [n, plan.advance, plan.byHand, revision], `/admin/cuts/${n}`);
  did(w, "admin", "cut_plan", ok, { cut: n, advance: plan.advance, byHand: plan.byHand, ties: plan.ties, forced: plan.forced, revision });
  return ok;
}

export async function releaseCut(w: World, n: 1 | 2) {
  const cut = await getCut(w, n);
  if (!cut) {
    problem(w, "Release", `There is no Cut ${n} to release`);
    return false;
  }
  // The release screen first, as an admin reviews it.
  const review = await w.admin.session.page("release review", `/admin/cuts/${n}/release`);
  if (review.status !== 200 || !review.text.includes("Application update")) problem(w, "Release", `The Cut ${n} release screen did not show the email`, review.status);
  return act(w, "releaseCut", "app/admin/cuts/actions.ts", [n, cut.revision], `/admin/cuts/${n}/release`);
}

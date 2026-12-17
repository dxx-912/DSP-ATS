import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// events.checkin_code is not granted to anyone. Always select these columns, never "*".
export const EVENT_COLUMNS =
  "id, cycle_id, round_number, name, starts_at, ends_at, location, voting_enabled, vote_budget, voting_state, checkin_open";

export type CycleEvent = {
  id: string;
  cycle_id: string;
  round_number: number;
  name: string;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  voting_enabled: boolean;
  vote_budget: number;
  voting_state: "not_started" | "open" | "closed";
  checkin_open: boolean;
};

// The viewer's active cycle and its events, as far as RLS lets them see. This is
// the real active cycle, a test persona's own test cycle, or the test cycle an
// admin is viewing. `now` is the real time, or the simulated time of a test cycle:
// use it for anything that depends on the date. Never filter on status = 'active': test cycles are active too.
export async function getActiveCycle(supabase: Supabase) {
  const { data: cycleId } = await supabase.rpc("my_cycle_id");
  if (!cycleId) return null;
  const { data: cycle } = await supabase.from("cycles").select("*").eq("id", cycleId).maybeSingle();
  if (!cycle) return null;
  const { data: events } = await supabase
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("cycle_id", cycle.id)
    .order("round_number");
  const simulated = cycle.is_test ? (cycle.test_config as { now?: string } | null)?.now : undefined;
  return { cycle, events: (events ?? []) as CycleEvent[], now: simulated ? new Date(simulated) : new Date() };
}

// The event happening now, or the next one coming up.
export function currentOrNextEvent(events: CycleEvent[], now = new Date()) {
  const t = now.getTime();
  return (
    events.find((e) => e.starts_at && e.ends_at && new Date(e.starts_at).getTime() <= t && new Date(e.ends_at).getTime() > t) ??
    events.find((e) => e.starts_at && new Date(e.starts_at).getTime() > t) ??
    null
  );
}

export function isLive(e: Pick<CycleEvent, "starts_at" | "ends_at">, now = new Date()) {
  return Boolean(e.starts_at && e.ends_at && new Date(e.starts_at) <= now && new Date(e.ends_at) > now);
}

// The round the chapter is on: the latest one that has started or has check-in open, or
// the round rushees were moved into by a cut, if that is further. Round 1 before rush.
export function currentRound(
  events: Pick<CycleEvent, "round_number" | "starts_at" | "checkin_open">[],
  now: Date,
  pipeline: { current_round: number; internal_status: string }[],
) {
  const started = events.filter((e) => e.checkin_open || (e.starts_at && new Date(e.starts_at) <= now)).map((e) => e.round_number);
  const moved = pipeline.filter((p) => p.internal_status !== "cut").map((p) => p.current_round);
  return Math.max(1, ...started, ...moved);
}

// Someone cut after Round 2 is still in Round 2, and not in Round 3.
export function isInRound(p: { internal_status: string; cut_after_round: number | null } | null, round: number) {
  if (!p || p.internal_status !== "cut") return true;
  return p.cut_after_round !== null && p.cut_after_round >= round;
}

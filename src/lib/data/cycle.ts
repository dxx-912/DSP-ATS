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

const SIGNED_URL_SECONDS = 600;

// Short lived signed URLs, created as the viewer so storage RLS decides access.
export async function signPhotos(supabase: Supabase, paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data } = await supabase.storage.from("photos").createSignedUrls(unique, SIGNED_URL_SECONDS);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

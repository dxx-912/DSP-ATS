import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type CutNumber = 1 | 2;
export const parseCut = (v: string): CutNumber | null => (v === "1" ? 1 : v === "2" ? 2 : null);

// Cut 1 follows Round 2, Cut 2 follows Round 3.
export const CUTS: Record<CutNumber, { after: number; next: number; ranked: string; suggested: number }> = {
  1: { after: 2, next: 3, ranked: "Rounds 1 and 2 together", suggested: 90 },
  2: { after: 3, next: 4, ranked: "Round 3", suggested: 40 },
};

// A saved cut with its decisions, or null. Admins only, by RLS.
export async function getCut(supabase: Supabase, cycleId: string, cut: CutNumber) {
  const { data } = await supabase
    .from("cuts")
    .select("id, revision, released_at, cut_decisions(rushee_id, advance, by_hand)")
    .eq("cycle_id", cycleId)
    .eq("cut_number", cut)
    .maybeSingle();
  return data;
}

export async function emailCounts(supabase: Supabase, cutId: string) {
  const { data } = await supabase.from("email_log").select("id, rushee_id, to_email, status, error, attempts, unsure_since, claimed_at, updated_at").eq("cut_id", cutId);
  return data ?? [];
}

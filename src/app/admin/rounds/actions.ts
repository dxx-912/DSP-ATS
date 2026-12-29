"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Runs as the signed in admin. The database functions check the role, keep the rules and
// write the audit log.

export type RoundsState = { error?: string };

const uuid = z.string().uuid();

function done(error: { message: string } | null): RoundsState {
  revalidatePath("/", "layout");
  if (!error) return {};
  if (/admin access required/i.test(error.message)) return { error: "Only admins can do this." };
  if (/still open for/i.test(error.message)) return { error: `${error.message}. Close it first.` };
  if (/has closed/i.test(error.message)) return { error: "Voting has already closed for this round." };
  if (/not in this round/i.test(error.message)) return { error: "They are not in this round." };
  return { error: "Could not save. Try again." };
}

export async function openVoting(eventId: string) {
  const supabase = await createClient();
  return done((await supabase.rpc("open_voting", { p_event_id: uuid.parse(eventId) })).error);
}

export async function closeVoting(eventId: string) {
  const supabase = await createClient();
  return done((await supabase.rpc("close_voting", { p_event_id: uuid.parse(eventId) })).error);
}

export async function setException(eventId: string, rusheeId: string, on: boolean) {
  const supabase = await createClient();
  return done((await supabase.rpc("set_vote_exception", { p_event_id: uuid.parse(eventId), p_rushee_id: uuid.parse(rusheeId), p_on: on })).error);
}

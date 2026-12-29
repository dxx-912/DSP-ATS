"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Runs as the signed in admin. The database functions check the role and write the audit log.

export type CheckInAdminState = { error?: string };

const uuid = z.string().uuid();

function done(error: { message: string } | null): CheckInAdminState {
  revalidatePath("/admin/check-in");
  if (!error) return {};
  if (/approved active/i.test(error.message)) return { error: "Only an approved active can work the door." };
  return { error: /admin access required/i.test(error.message) ? "Only admins can do this." : "Could not save. Try again." };
}

export async function setCheckInOpen(eventId: string, open: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_check_in_open", { p_event_id: uuid.parse(eventId), p_open: open });
  return done(error);
}

export async function newCode(eventId: string) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("rotate_check_in_code", { p_event_id: uuid.parse(eventId) });
  return done(error);
}

export async function setDoorActive(memberId: string, on: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_door_active", { p_member_id: uuid.parse(memberId), p_on: on });
  return done(error);
}

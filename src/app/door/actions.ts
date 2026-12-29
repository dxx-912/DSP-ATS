"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { removePhoto, signSmallPhotos } from "@/lib/data/photos";
import { createClient } from "@/lib/supabase/server";

// Runs as the signed in admin or door active. The database functions check who they are.

const uuid = z.string().uuid();

export type DoorMatch = { id: string; name: string; preferred: string | null; year: string; photo: string | null; checkedIn: boolean };

export async function searchDoor(eventId: string, query: string): Promise<{ matches: DoorMatch[]; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("door_search", { p_event_id: uuid.parse(eventId), p_query: String(query).slice(0, 80) });
  if (error) return { matches: [], error: /door access/i.test(error.message) ? "You are not on the door for this cycle." : "Could not search. Try again." };
  const photos = await signSmallPhotos(supabase, data.map((r) => r.photo_path));
  return {
    matches: data.map((r) => ({
      id: r.rushee_id,
      name: r.full_name ?? "Unknown",
      preferred: r.preferred_name,
      year: r.year,
      photo: photos.get(r.photo_path) ?? null,
      checkedIn: r.checked_in,
    })),
  };
}

export async function checkInByName(eventId: string, rusheeId: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("manual_check_in", { p_event_id: uuid.parse(eventId), p_rushee_id: uuid.parse(rusheeId) });
  if (error) {
    if (/not on the list/i.test(error.message)) return { error: "Not on the list for this event" };
    if (/not open/i.test(error.message)) return { error: "Check-in is closed" };
    if (/door access/i.test(error.message)) return { error: "You are not on the door for this cycle" };
    return { error: "Could not check in. Try again." };
  }
  revalidatePath("/door");
  revalidatePath("/admin/check-in");
  return {};
}

// Admins only. Also removes the selfie, which nothing points to any more.
export async function undoCheckIn(eventId: string, rusheeId: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data: photo, error } = await supabase.rpc("undo_check_in", { p_event_id: uuid.parse(eventId), p_rushee_id: uuid.parse(rusheeId) });
  if (error) {
    if (/voting has closed/i.test(error.message)) return { error: "Voting has closed for this round, so this check-in is final." };
    if (/admin access/i.test(error.message)) return { error: "Only admins can undo a check-in." };
    return { error: "Could not undo. Try again." };
  }
  if (photo) await removePhoto(photo);
  revalidatePath("/door");
  revalidatePath("/admin/check-in");
  revalidatePath(`/rushees/${rusheeId}`);
  return {};
}

"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRushee } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { removePhoto, savePhoto } from "@/lib/data/photos";
import { photoFrom } from "@/lib/data/rushee-profile";
import { createClient } from "@/lib/supabase/server";

export type CheckInState = { error?: string };

const WRONG_CODE = "That code is wrong or expired. Check the sign at the door.";

// The database decides: the code must match an event with check-in open, in the
// rushee's own cycle, that they have been released into. Rounds 1 to 3 need a selfie.
export async function checkIn(formData: FormData): Promise<CheckInState> {
  const code = String(formData.get("code") ?? "").replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) return { error: "Enter the code shown at the door." };

  const viewer = await requireRushee();
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);
  const event = active?.events.find((e) => e.checkin_open);
  if (!event) return { error: WRONG_CODE };

  let path: string | undefined;
  if (event.round_number <= 3) {
    const selfie = photoFrom(formData);
    if (!selfie) return { error: "Take a selfie to check in." };
    path = `${event.cycle_id}/${viewer.rushee.id}/checkin-${event.round_number}-${randomUUID().slice(0, 8)}.jpg`;
    const problem = await savePhoto(path, selfie);
    if (problem) return { error: problem };
  }

  const { data: isNew, error } = await supabase.rpc("check_in", { p_code: code, p_photo_path: path });
  // Refused, or already checked in: this selfie is not used.
  if (path && (error || !isNew)) await removePhoto(path);
  if (error) {
    if (/wrong or expired/i.test(error.message)) return { error: WRONG_CODE };
    if (/not on the list/i.test(error.message)) return { error: "We could not check you in. Ask someone at the door." };
    if (/selfie/i.test(error.message)) return { error: "Take a selfie to check in." };
    return { error: "Could not check in. Try again." };
  }
  revalidatePath("/portal");
  return {};
}

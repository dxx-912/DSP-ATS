"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type CheckInState = { error?: string };

// The database decides: the code must match an event with check-in open, in the
// rushee's own cycle, that they have been released into.
export async function checkIn(_prev: CheckInState, formData: FormData): Promise<CheckInState> {
  const code = String(formData.get("code") ?? "").replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) return { error: "Enter the code shown at the door." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("check_in", { p_code: code });
  if (error) {
    if (/wrong or expired/i.test(error.message)) return { error: "That code is wrong or expired. Check the sign at the door." };
    if (/not on the list/i.test(error.message)) return { error: "We could not check you in. Ask someone at the door." };
    return { error: "Could not check in. Try again." };
  }
  revalidatePath("/portal");
  return {};
}

"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseProfile, photoFrom, saveRegistrationPhoto, toRpcArgs, type ProfileFormState } from "@/lib/data/rushee-profile";

export async function updateProfile(_prev: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const { data, fieldErrors } = parseProfile(formData);
  if (!data) return { fieldErrors };

  const supabase = await createClient();
  const { data: rushee, error } = await supabase.rpc("update_my_rushee_profile", toRpcArgs(data));
  if (error) {
    if (/closed/i.test(error.message)) return { error: "Profile edits are closed." };
    return { error: "Could not save. Try again." };
  }

  const photo = photoFrom(formData);
  if (photo) {
    const photoError = await saveRegistrationPhoto(supabase, rushee.cycle_id, rushee.id, photo);
    if (photoError) return { error: photoError };
  }

  revalidatePath("/portal");
  return { saved: true };
}

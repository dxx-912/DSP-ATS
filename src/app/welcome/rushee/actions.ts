"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { parseProfile, photoFrom, saveRegistrationPhoto, toRpcArgs, type ProfileFormState } from "@/lib/data/rushee-profile";

export async function registerRushee(_prev: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const { data, fieldErrors } = parseProfile(formData);
  if (!data) return { fieldErrors };
  const photo = photoFrom(formData);
  if (!photo) return { error: "Add a photo so actives can remember you." };

  const supabase = await createClient();
  const { data: rushee, error } = await supabase.rpc("register_rushee", toRpcArgs(data));
  if (error) {
    if (/already registered/i.test(error.message)) redirect("/portal");
    if (/not open/i.test(error.message)) return { error: "Registration is closed right now." };
    if (/members cannot/i.test(error.message)) return { error: "Chapter members cannot register as rushees." };
    return { error: "Could not register. Try again." };
  }

  // Registration counts even if the photo fails. The portal asks for it again.
  await saveRegistrationPhoto(supabase, rushee.cycle_id, rushee.id, photo);

  redirect("/portal?welcome=1");
}

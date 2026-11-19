"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type RequestState = { error?: string };

const schema = z.object({
  fullName: z.string().trim().min(1, "Enter your full name.").max(120),
  preferredName: z.string().trim().max(80).optional(),
});

export async function requestAccess(_prev: RequestState, formData: FormData): Promise<RequestState> {
  const parsed = schema.safeParse({
    fullName: formData.get("fullName"),
    preferredName: formData.get("preferredName") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_active_access", {
    p_full_name: parsed.data.fullName,
    p_preferred_name: parsed.data.preferredName,
  });
  if (error && !/already requested/i.test(error.message)) return { error: "Could not send your request. Try again." };

  redirect("/pending");
}

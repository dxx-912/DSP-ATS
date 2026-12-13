"use server";

import { redirect } from "next/navigation";
import { SEED_EMAIL } from "@/lib/dev/accounts";
import { devToolsEnabled } from "@/lib/dev/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type DevSignInState = { error?: string };

// Signs in as a seeded user without an email code. Local development only.
// Checked again here so the action is inert even if it were ever reachable.
export async function devSignIn(_prev: DevSignInState, formData: FormData): Promise<DevSignInState> {
  if (!devToolsEnabled()) return { error: "Dev tools are off." };
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!SEED_EMAIL.test(email)) return { error: "Only seeded accounts (seed.*@g.ucla.edu)." };

  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) return { error: "No such seeded user. Run pnpm db:reset." };

  const supabase = await createClient();
  await supabase.auth.signOut();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: data.properties.hashed_token,
  });
  if (verifyError) return { error: verifyError.message };

  redirect("/");
}

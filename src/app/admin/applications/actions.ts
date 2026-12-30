"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// The database checks the role and writes the audit log.
export async function reopenApplication(rusheeId: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_application", { p_rushee_id: z.string().uuid().parse(rusheeId) });
  revalidatePath("/admin/applications");
  if (!error) return {};
  if (/admin access required/i.test(error.message)) return { error: "Only admins can do this." };
  if (/not open/i.test(error.message)) return { error: "The application is not open to this rushee." };
  return { error: "Could not reopen it. Try again." };
}

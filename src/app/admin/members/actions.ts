"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { error?: string };

const id = z.string().uuid();

// Each action runs as the signed in user. The database functions check that the
// caller is an admin and write the audit log, so nothing here is trusted.
async function run(fn: (s: Awaited<ReturnType<typeof createClient>>) => PromiseLike<{ error: { message: string } | null }>) {
  const supabase = await createClient();
  const { error } = await fn(supabase);
  revalidatePath("/admin/members");
  if (!error) return {};
  if (/last admin/i.test(error.message)) return { error: "You cannot remove the last admin." };
  if (/admin access required/i.test(error.message)) return { error: "Only admins can do this." };
  return { error: "Something went wrong. Refresh and try again." };
}

export async function approve(memberId: string): Promise<ActionResult> {
  const m = id.parse(memberId);
  return run((s) => s.rpc("approve_member", { p_member_id: m }));
}

export async function revoke(memberId: string): Promise<ActionResult> {
  const m = id.parse(memberId);
  return run((s) => s.rpc("revoke_member", { p_member_id: m }));
}

export async function setRole(memberId: string, role: "active" | "admin"): Promise<ActionResult> {
  const m = id.parse(memberId);
  const r = z.enum(["active", "admin"]).parse(role);
  return run((s) => s.rpc("set_member_role", { p_member_id: m, p_role: r }));
}

export async function setNewInitiate(memberId: string, value: boolean): Promise<ActionResult> {
  const m = id.parse(memberId);
  return run((s) => s.rpc("set_new_initiate", { p_member_id: m, p_value: z.boolean().parse(value) }));
}

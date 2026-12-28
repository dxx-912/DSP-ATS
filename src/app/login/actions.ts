"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { endAdminView, hasReturnSession, leavePersona } from "@/lib/test-cycles/session";

export type LoginState = { step: "email" | "code"; email?: string; error?: string };

const emailSchema = z.string().trim().toLowerCase().email();
const NOT_UCLA = "Use your UCLA email (ending in ucla.edu or g.ucla.edu).";

export async function sendCode(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { step: "email", error: "Enter a valid email" };
  const email = parsed.data;

  const supabase = await createClient();

  // Friendly early check. The database trigger on auth.users is what enforces it.
  const { data: allowed, error: checkError } = await supabase.rpc("is_allowed_email", { p_email: email });
  if (checkError) return { step: "email", email, error: "Could not reach the server. Try again." };
  if (!allowed) return { step: "email", email, error: NOT_UCLA };

  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) {
    if (error.status === 429) return { step: "email", email, error: "Too many codes sent. Wait a few minutes and try again." };
    if (/database error/i.test(error.message)) return { step: "email", email, error: NOT_UCLA };
    return { step: "email", email, error: "Could not send a code. Try again." };
  }
  return { step: "code", email };
}

export async function verifyCode(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = emailSchema.safeParse(formData.get("email"));
  const token = String(formData.get("token") ?? "").replace(/\s/g, "");
  if (!email.success) return { step: "email", error: "Enter your email again" };
  if (!/^\d{6}$/.test(token)) return { step: "code", email: email.data, error: "Enter the 6 digit code" };

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email: email.data, token, type: "email" });
  if (error) return { step: "code", email: email.data, error: "That code is wrong or expired." };

  // A new sign in always starts in the real cycle.
  await endAdminView();

  redirect("/");
}

export async function signOut() {
  // Signing out of a test persona returns to the admin who stepped into it.
  if (await hasReturnSession()) redirect((await leavePersona()) ? "/admin/test-cycles" : "/login");
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

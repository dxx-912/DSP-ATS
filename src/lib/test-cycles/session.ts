import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Act-as for test personas.
//
// Stepping in: the admin's own session tokens are put aside in an httpOnly cookie,
// then the browser gets a session for the persona. The persona session is minted
// on the server with the service role, only after the database has confirmed the
// caller is a real admin and the target is a persona (log_test_act_as).
//
// Stepping out: the persona session is signed out and the admin's saved session is
// restored. Nothing new is granted: the browser already held those tokens.

const RETURN_COOKIE = "dsp-test-return";
// Present while a test persona or admin view is in use, so the banner only queries
// the database for people who are testing.
export const TEST_MODE_COOKIE = "dsp-test-mode";

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 12,
};

export async function setTestModeCookie(on: boolean) {
  const store = await cookies();
  if (on) store.set(TEST_MODE_COOKIE, "1", cookieOptions);
  else store.delete(TEST_MODE_COOKIE);
}

// Caller must already be a real admin. Returns an error message, or null on success.
export async function enterPersona(personaUserId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data: email, error } = await supabase.rpc("log_test_act_as", { p_persona_user_id: personaUserId });
  if (error || !email) return "That is not a test persona.";

  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (!session) return "Sign in again first.";

  const { data: link, error: linkError } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !link.properties?.hashed_token) return "Could not start the test session.";

  const store = await cookies();
  store.set(RETURN_COOKIE, JSON.stringify({ a: session.access_token, r: session.refresh_token }), cookieOptions);

  const { error: verifyError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (verifyError) return "Could not start the test session.";
  store.set(TEST_MODE_COOKIE, "1", cookieOptions);
  return null;
}

// True only when the signed in user is a persona and an admin session is saved.
export async function hasReturnSession() {
  if (!(await cookies()).get(RETURN_COOKIE)) return false;
  const { data } = await (await createClient()).rpc("my_test_context");
  return Boolean(data?.some((c) => c.mode === "persona"));
}

// Ends the persona session and restores the admin. Returns false if there was no
// saved admin session or it could not be restored (the user then signs in again).
export async function leavePersona(): Promise<boolean> {
  const store = await cookies();
  const raw = store.get(RETURN_COOKIE)?.value;
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  store.delete(RETURN_COOKIE);
  store.delete(TEST_MODE_COOKIE);
  if (!raw) return false;

  let saved: { a?: string; r?: string };
  try {
    saved = JSON.parse(raw);
  } catch {
    return false;
  }
  if (!saved.a || !saved.r) return false;
  const { data, error } = await supabase.auth.setSession({ access_token: saved.a, refresh_token: saved.r });
  if (error || !data.session) return false;

  // Admin view may still be on for this admin. Keep the banner if so.
  const { data: ctx } = await supabase.rpc("my_test_context");
  if (ctx?.length) store.set(TEST_MODE_COOKIE, "1", cookieOptions);
  return true;
}

// The admin whose session was put aside when they stepped into a persona, as a client
// that acts as them. For test tools that a real admin uses from inside a persona, such as
// the test rush control bar. The database still checks the role on every call.
// Server actions only: a refreshed session is written back to the cookie.
export async function savedAdminClient() {
  const store = await cookies();
  const raw = store.get(RETURN_COOKIE)?.value;
  if (!raw) return null;
  let saved: { a?: string; r?: string };
  try {
    saved = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!saved.a || !saved.r) return null;
  const client = createSupabaseClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.setSession({ access_token: saved.a, refresh_token: saved.r });
  if (error || !data.session) return null;
  if (data.session.access_token !== saved.a) {
    store.set(RETURN_COOKIE, JSON.stringify({ a: data.session.access_token, r: data.session.refresh_token }), cookieOptions);
  }
  return client;
}

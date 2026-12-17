import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";
import type { Database } from "@/lib/database.types";

export type Client = SupabaseClient<Database>;

const env = () => ({
  url: process.env.TEST_SUPABASE_URL!,
  publishable: process.env.TEST_PUBLISHABLE_KEY!,
  secret: process.env.TEST_SECRET_KEY!,
  dbUrl: process.env.TEST_DB_URL!,
  mailpit: process.env.TEST_MAILPIT_URL!,
});

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export const anonClient = (): Client => createClient<Database>(env().url, env().publishable, noSession);
export const serviceClient = (): Client => createClient<Database>(env().url, env().secret, noSession);

export type TestUser = { id: string; email: string; client: Client };

export const PASSWORD = "test-password-1234";

export function testEmail(domain = "g.ucla.edu") {
  return `test.${randomUUID().slice(0, 8)}@${domain}`;
}

// Creates a confirmed auth user and returns a client signed in as them.
export async function createUser(domain = "g.ucla.edu"): Promise<TestUser> {
  const email = testEmail(domain);
  const svc = serviceClient();
  const { data, error } = await svc.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id: data.user.id, email, client };
}

// Inserts a members row directly with the service role (test setup only).
export async function makeMember(
  user: TestUser,
  role: "active" | "admin",
  status: "pending" | "approved" | "revoked",
) {
  const { data, error } = await serviceClient()
    .from("members")
    .insert({ user_id: user.id, role, status, approved_at: status === "approved" ? new Date().toISOString() : null })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function createMember(role: "active" | "admin", status: "pending" | "approved" | "revoked") {
  const user = await createUser();
  const member = await makeMember(user, role, status);
  return { ...user, member };
}

export async function publicTables(): Promise<string[]> {
  const { data, error } = await serviceClient().rpc("rls_report");
  if (error) throw error;
  return data.map((r) => r.table_name);
}

// Runs fn inside a transaction that is always rolled back.
export async function inRollback<T>(fn: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: env().dbUrl });
  await db.connect();
  try {
    await db.query("begin");
    return await fn(db);
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
}

// Inside a transaction, act as an authenticated user, the way PostgREST does.
export async function actAs(db: pg.Client, userId: string) {
  await db.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  await db.query("set local role authenticated");
}

export async function latestOtpCode(email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${env().mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const body = (await res.json()) as { messages?: { ID: string }[] };
    const id = body.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${env().mailpit}/api/v1/message/${id}`)).json()) as { Text: string };
      const code = msg.Text.match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No OTP email arrived for ${email}`);
}

// A read is "denied" if it errors or returns no rows.
export async function visibleRows(client: Client, table: string) {
  const { data, error } = await (client as SupabaseClient).from(table).select("*");
  if (error) return [];
  return data as Record<string, unknown>[];
}

// The active cycle, with registration open. Creates one if the database has none.
export async function openActiveCycle(): Promise<{ id: string }> {
  const svc = serviceClient();
  const { data: existing } = await svc
    .from("cycles")
    .select("id, registration_open")
    .eq("status", "active")
    .eq("is_test", false)
    .maybeSingle();
  if (existing) {
    if (!existing.registration_open) await svc.from("cycles").update({ registration_open: true }).eq("id", existing.id);
    return { id: existing.id };
  }
  const { data, error } = await svc
    .from("cycles")
    .insert({ name: `Test ${randomUUID().slice(0, 6)}`, status: "active", registration_open: true })
    .select("id")
    .single();
  if (error) throw error;
  const rounds = [1, 2, 3, 4, 5].map((n) => ({
    cycle_id: data.id,
    round_number: n,
    name: `Round ${n}`,
    starts_at: new Date(Date.now() + n * 86_400_000).toISOString(),
    ends_at: new Date(Date.now() + n * 86_400_000 + 7_200_000).toISOString(),
    voting_enabled: n <= 3,
  }));
  const { error: eventsError } = await svc.from("events").insert(rounds);
  if (eventsError) throw eventsError;
  return { id: data.id };
}

export const REGISTRATION = {
  p_full_name: "Riley Rushee",
  p_preferred_name: "Riley",
  p_pronouns: "they/them",
  p_phone: "(310) 555-0100",
  p_year: "Second year",
  p_major: "Economics",
};

// A user registered as a rushee in the active cycle, through the real registration function.
export async function createRushee() {
  await openActiveCycle();
  const user = await createUser();
  const { data, error } = await user.client.rpc("register_rushee", REGISTRATION);
  if (error) throw error;
  return { ...user, rushee: data };
}

// A tiny valid JPEG for storage tests.
export const TINY_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

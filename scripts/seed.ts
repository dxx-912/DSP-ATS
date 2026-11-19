// Seed a realistic fake cycle into the LOCAL database.
//   pnpm db:reset   wipes the local database, reapplies migrations, then runs this
//   pnpm seed       runs this on its own (skips if already seeded)
//
// Target scale (CLAUDE.md): 200 rushees, 50 actives, 3 admins, events, votes,
// applications, interviews. Phase 0 seeds people and roles. Each later phase
// fills in its section below.
//
// Every seeded email starts with "seed." so it is easy to spot.
// Sign in locally as any of them: enter the email, then read the code at the
// local Mailpit inbox (http://127.0.0.1:55324).
import { execSync } from "node:child_process";
import { faker } from "@faker-js/faker";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/database.types";

const COUNTS = { admins: 3, actives: 50, pendingActives: 5, newInitiates: 12, rushees: 200 };

faker.seed(2027);

function localStack() {
  const status = JSON.parse(execSync("supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
  const host = new URL(status.API_URL).hostname;
  if (!["127.0.0.1", "localhost"].includes(host)) throw new Error(`Refusing to seed ${status.API_URL}`);
  return { url: status.API_URL as string, secret: status.SECRET_KEY as string };
}

const { url, secret } = localStack();
const db = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

type Person = { email: string; fullName: string; preferredName: string | null; phone: string };

function person(prefix: string, i: number): Person {
  const first = faker.person.firstName();
  const last = faker.person.lastName();
  return {
    email: `seed.${prefix}${String(i).padStart(3, "0")}@g.ucla.edu`,
    fullName: `${first} ${last}`,
    preferredName: faker.helpers.maybe(() => faker.person.firstName(), { probability: 0.2 }) ?? null,
    phone: faker.helpers.replaceSymbols("(###) ###-####"),
  };
}

async function createPerson(p: Person): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({ email: p.email, email_confirm: true });
  if (error) throw new Error(`${p.email}: ${error.message}`);
  const { error: profileError } = await db
    .from("profiles")
    .update({ full_name: p.fullName, preferred_name: p.preferredName, phone: p.phone })
    .eq("user_id", data.user.id);
  if (profileError) throw profileError;
  return data.user.id;
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

async function seedMembers() {
  const admins = Array.from({ length: COUNTS.admins }, (_, i) => person("admin", i + 1));
  const actives = Array.from({ length: COUNTS.actives }, (_, i) => person("active", i + 1));
  const pending = Array.from({ length: COUNTS.pendingActives }, (_, i) => person("pending", i + 1));

  const adminIds = await inBatches(admins, 10, createPerson);
  const activeIds = await inBatches(actives, 10, createPerson);
  const pendingIds = await inBatches(pending, 10, createPerson);

  const now = new Date().toISOString();
  // Every row lists every column: in a bulk insert PostgREST sets missing keys to null.
  const rows: Database["public"]["Tables"]["members"]["Insert"][] = [
    ...adminIds.map((user_id) => ({
      user_id,
      role: "admin" as const,
      status: "approved" as const,
      approved_at: now,
      approved_by: null,
      is_new_initiate: false,
    })),
    ...activeIds.map((user_id, i) => ({
      user_id,
      role: "active" as const,
      status: "approved" as const,
      approved_at: now,
      approved_by: adminIds[0],
      is_new_initiate: i < COUNTS.newInitiates,
    })),
    ...pendingIds.map((user_id) => ({
      user_id,
      role: "active" as const,
      status: "pending" as const,
      approved_at: null,
      approved_by: null,
      is_new_initiate: false,
    })),
  ];
  const { error } = await db.from("members").insert(rows);
  if (error) throw error;

  console.log(`  ${adminIds.length} admins, ${activeIds.length} actives (${COUNTS.newInitiates} new initiates), ${pendingIds.length} pending`);
}

// Phase 1: cycle "Winter 2027", events for rounds 1 to 5, status templates, 200 rushees with photos.
// Phase 2: check-ins.  Phase 3: votes and cuts.  Phase 4: comments.
// Phase 5: applications.  Phase 6: rooms and slots.  Phase 7: evaluations (rubric from docs/rubric.md).
// Phase 8: deliberation.  Phase 9: bids and calls.

async function main() {
  const { count } = await db.from("profiles").select("*", { count: "exact", head: true }).like("email", "seed.%");
  if (count) {
    console.log(`Already seeded (${count} seed users). Run "pnpm db:reset" to start over.`);
    return;
  }
  console.log(`Seeding ${url}`);
  await seedMembers();
  console.log("Done. Admin sign in: seed.admin001@g.ucla.edu (code arrives in Mailpit).");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

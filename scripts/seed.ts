// Seed a realistic demo cycle into the LOCAL database.
//   pnpm db:reset   wipes the local database, reapplies migrations, then runs this
//   pnpm seed       runs this on its own (skips if already seeded)
//
// What it creates (CLAUDE.md target scale):
//   3 admins, 50 actives (12 new initiates), 5 pending, 4 signed in users with no role
//   Winter 2026 (closed) and Winter 2027 (active, registration open)
//   Winter 2027 is mid rush: Meet the Chapter was two days ago (voting closed),
//   Social Night is tonight (check-in and voting open), the rest is upcoming.
//   200 rushees with photos (10 without), check-ins with selfies for both nights, votes.
//   seed.active001 and seed.active002 work the door.
//
// Every seeded email starts with "seed." so it is easy to spot. Sign in as any of
// them with the dev role switcher (pnpm dev:local), or with a code from Mailpit.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { faker } from "@faker-js/faker";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/database.types";
import { fakeSelfie, photoFiles, putPhoto } from "../src/lib/photo-files";

type Tables = Database["public"]["Tables"];

const COUNTS = { admins: 3, actives: 50, pendingActives: 5, newInitiates: 12, newUsers: 4, rushees: 200 };
const NO_PHOTO_FROM = 191; // rushee191 to rushee200 have not added a photo yet
const PHOTO_CACHE = path.resolve(import.meta.dirname, "../.seed-cache/photos");

faker.seed(2027);

function localStack() {
  const status = JSON.parse(execSync("supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
  const host = new URL(status.API_URL).hostname;
  if (!["127.0.0.1", "localhost"].includes(host)) throw new Error(`Refusing to seed ${status.API_URL}`);
  return { url: status.API_URL as string, secret: status.SECRET_KEY as string };
}

const { url, secret } = localStack();
const db = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function must<T>(res: { data: T; error: unknown }, what: string): NonNullable<T> {
  if (res.error) throw new Error(`${what}: ${JSON.stringify(res.error)}`);
  return res.data as NonNullable<T>;
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map((item, j) => fn(item, i + j)))));
  }
  return out;
}

// An instant at a wall clock time in Los Angeles, `dayOffset` days from today.
function laTime(dayOffset: number, hour: number, minute = 0): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  const base = new Date(`${today}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dayOffset);
  const day = base.toISOString().slice(0, 10);
  const probe = new Date(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "longOffset" })
    .formatToParts(probe)
    .find((p) => p.type === "timeZoneName")!.value.replace("GMT", "");
  return new Date(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00${offset || "Z"}`).toISOString();
}

const addMinutes = (iso: string, m: number) => new Date(new Date(iso).getTime() + m * 60_000).toISOString();

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

type Sex = "female" | "male";
type Person = {
  email: string;
  fullName: string;
  preferredName: string | null;
  pronouns: string | null;
  phone: string;
  sex: Sex;
};

function person(prefix: string, i: number, sex: Sex = faker.helpers.arrayElement(["female", "male"])): Person {
  const first = faker.person.firstName(sex);
  const last = faker.person.lastName();
  const pronouns = faker.helpers.maybe(
    () => faker.helpers.weightedArrayElement([
      { weight: 9, value: sex === "female" ? "she/her" : "he/him" },
      { weight: 1, value: "they/them" },
    ]),
    { probability: 0.55 },
  );
  return {
    email: `seed.${prefix}${String(i).padStart(3, "0")}@g.ucla.edu`,
    fullName: `${first} ${last}`,
    preferredName: faker.helpers.maybe(() => faker.person.firstName(sex), { probability: 0.12 }) ?? null,
    pronouns: pronouns ?? null,
    phone: faker.helpers.replaceSymbols("(310) ###-####"),
    sex,
  };
}

async function createPerson(p: Person): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({ email: p.email, email_confirm: true });
  if (error) throw new Error(`${p.email}: ${error.message}`);
  must(
    await db
      .from("profiles")
      .update({ full_name: p.fullName, preferred_name: p.preferredName, pronouns: p.pronouns, phone: p.phone })
      .eq("user_id", data.user.id),
    "profile",
  );
  return data.user.id;
}

async function seedMembers() {
  const admins = Array.from({ length: COUNTS.admins }, (_, i) => person("admin", i + 1));
  const actives = Array.from({ length: COUNTS.actives }, (_, i) => person("active", i + 1));
  const pending = Array.from({ length: COUNTS.pendingActives }, (_, i) => person("pending", i + 1));
  const newUsers = Array.from({ length: COUNTS.newUsers }, (_, i) => person("new", i + 1));

  const adminIds = await inBatches(admins, 10, createPerson);
  const activeIds = await inBatches(actives, 10, createPerson);
  const pendingIds = await inBatches(pending, 10, createPerson);
  // New users get an auth account but no name yet, like a real first sign in.
  await inBatches(newUsers, 10, async (p) => {
    const { error } = await db.auth.admin.createUser({ email: p.email, email_confirm: true });
    if (error) throw error;
  });

  const now = new Date().toISOString();
  const rows: Tables["members"]["Insert"][] = [
    ...adminIds.map((user_id) => ({
      user_id, role: "admin" as const, status: "approved" as const, approved_at: now, approved_by: null, is_new_initiate: false,
    })),
    ...activeIds.map((user_id, i) => ({
      user_id, role: "active" as const, status: "approved" as const, approved_at: now, approved_by: adminIds[0],
      is_new_initiate: i < COUNTS.newInitiates,
    })),
    ...pendingIds.map((user_id) => ({
      user_id, role: "active" as const, status: "pending" as const, approved_at: null, approved_by: null, is_new_initiate: false,
    })),
  ];
  const members = must(await db.from("members").insert(rows).select("id, user_id, role, status"), "members");
  console.log(`  ${adminIds.length} admins, ${activeIds.length} actives (${COUNTS.newInitiates} new initiates), ${pendingIds.length} pending, ${newUsers.length} new users`);
  return {
    approved: members.filter((m) => m.status === "approved"),
    adminMemberId: members.find((m) => m.user_id === adminIds[0])!.id,
    doorMembers: members.filter((m) => m.user_id === activeIds[0] || m.user_id === activeIds[1]),
  };
}

// ---------------------------------------------------------------------------
// Cycles and events
// ---------------------------------------------------------------------------

const TEMPLATES: Record<Tables["status_templates"]["Insert"]["status"], { title: string; body: string }> = {
  registered: {
    title: "You're registered",
    body: "Thanks for registering for rush. Both open houses are open to everyone, so come to as many as you can. We can't wait to meet you.",
  },
  invited_next_round: {
    title: "You're invited to the next round",
    body: "We enjoyed getting to know you and would love to see you at our next event. Details are below.",
  },
  not_moving_forward: {
    title: "Thank you for rushing",
    body: "Thank you for spending time with us. We are not able to move forward with your candidacy this cycle. We hope to see you around campus, and you are always welcome to rush again.",
  },
  application_open: {
    title: "Your application is open",
    body: "You're invited to apply. Complete your application and book an interview time before the deadline.",
  },
  interview_booked: {
    title: "Your interview is booked",
    body: "You're all set. Your interview time and room are below. Please arrive five minutes early.",
  },
  final_decision: {
    title: "Final decision",
    body: "Thank you for going through rush with us. A member of the chapter will reach out to you directly.",
  },
};

async function seedCycles() {
  // Last year's cycle, closed. Shows up in the admin cycle list.
  const past = must(
    await db.from("cycles").insert({ name: "Winter 2026", status: "closed", registration_open: false }).select().single(),
    "past cycle",
  );
  type EventSeed = Omit<Tables["events"]["Insert"], "cycle_id">;
  const pastEvents: Tables["events"]["Insert"][] = ([
    { round_number: 1, name: "Meet the Chapter", starts_at: "2026-01-12T03:00:00Z", ends_at: "2026-01-12T05:00:00Z", location: "Ackerman Grand Ballroom", voting_enabled: true, voting_state: "closed" },
    { round_number: 2, name: "Social Night", starts_at: "2026-01-13T03:00:00Z", ends_at: "2026-01-13T05:30:00Z", location: "Kerckhoff Grand Salon", voting_enabled: true, voting_state: "closed" },
    { round_number: 3, name: "Professional Night", starts_at: "2026-01-15T03:00:00Z", ends_at: "2026-01-15T05:00:00Z", location: "Korn Convocation Hall", voting_enabled: true, voting_state: "closed" },
    { round_number: 4, name: "Aftermath", starts_at: "2026-01-17T02:00:00Z", ends_at: "2026-01-17T05:00:00Z", location: "Sunset Canyon Recreation Center", voting_enabled: false, voting_state: "not_started" },
    { round_number: 5, name: "Bid Interviews", starts_at: "2026-01-18T18:00:00Z", ends_at: "2026-01-19T01:00:00Z", location: "Bunche Hall", voting_enabled: false, voting_state: "not_started" },
  ] satisfies EventSeed[]).map((e) => ({ ...e, cycle_id: past.id, vote_budget: 3, checkin_open: false, checkin_code: null }));
  must(await db.from("events").insert(pastEvents), "past events");

  const cycle = must(
    await db.from("cycles").insert({ name: "Winter 2027", status: "active", registration_open: true }).select().single(),
    "cycle",
  );

  const r1Start = laTime(-2, 19);
  const r2Start = laTime(0, 19);
  const events: Tables["events"]["Insert"][] = ([
    { round_number: 1, name: "Meet the Chapter", starts_at: r1Start, ends_at: addMinutes(r1Start, 120), location: "Ackerman Grand Ballroom", voting_enabled: true, voting_state: "closed", checkin_open: false, checkin_code: null },
    { round_number: 2, name: "Social Night", starts_at: r2Start, ends_at: addMinutes(r2Start, 150), location: "Kerckhoff Grand Salon", voting_enabled: true, voting_state: "open", checkin_open: true, checkin_code: "K7Q2" },
    { round_number: 3, name: "Professional Night", starts_at: laTime(2, 18, 30), ends_at: laTime(2, 20, 30), location: "Korn Convocation Hall, Anderson", voting_enabled: true, voting_state: "not_started", checkin_open: false, checkin_code: null },
    { round_number: 4, name: "Aftermath", starts_at: laTime(4, 18), ends_at: laTime(4, 21), location: "Sunset Canyon Recreation Center", voting_enabled: false, voting_state: "not_started", checkin_open: false, checkin_code: null },
    { round_number: 5, name: "Bid Interviews", starts_at: laTime(6, 10), ends_at: laTime(6, 17), location: "Bunche Hall", voting_enabled: false, voting_state: "not_started", checkin_open: false, checkin_code: null },
  ] satisfies EventSeed[]).map((e) => ({ ...e, cycle_id: cycle.id, vote_budget: 3 }));
  const inserted = must(await db.from("events").insert(events).select("id, round_number, starts_at"), "events");

  for (const c of [past, cycle]) {
    must(
      await db.from("status_templates").insert(
        Object.entries(TEMPLATES).map(([status, t]) => ({
          cycle_id: c.id, status: status as Tables["status_templates"]["Insert"]["status"], title: t.title, body: t.body,
        })),
      ),
      "templates",
    );
  }

  const byRound = Object.fromEntries(inserted.map((e) => [e.round_number, e]));
  console.log(`  Cycles: Winter 2026 (closed), Winter 2027 (active), ${inserted.length} events`);
  return { cycleId: cycle.id, r1: byRound[1], r2: byRound[2] };
}

// ---------------------------------------------------------------------------
// Rushees
// ---------------------------------------------------------------------------

const MAJORS = [
  "Business Economics", "Economics", "Computer Science", "Cognitive Science", "Statistics and Data Science",
  "Mathematics of Computation", "Psychology", "Political Science", "Communication", "Mechanical Engineering",
  "Molecular Biology", "Sociology", "Applied Mathematics", "Data Theory", "Electrical Engineering",
  "Philosophy", "Global Studies", "Public Affairs", "Design Media Arts", "Psychobiology", "Undeclared",
];
const YEARS = [
  { weight: 34, value: "First year" },
  { weight: 36, value: "Second year" },
  { weight: 20, value: "Third year" },
  { weight: 8, value: "Fourth year" },
  { weight: 2, value: "Fifth year or more" },
];

// randomuser.me has 100 men and 100 women portraits. Cached so reseeding is fast and offline.
async function portrait(sex: Sex, n: number): Promise<Buffer | null> {
  const kind = sex === "female" ? "women" : "men";
  const file = path.join(PHOTO_CACHE, `${kind}-${n}.jpg`);
  if (existsSync(file)) return readFileSync(file);
  try {
    const res = await fetch(`https://randomuser.me/api/portraits/${kind}/${n}.jpg`);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    mkdirSync(PHOTO_CACHE, { recursive: true });
    writeFileSync(file, buf);
    return buf;
  } catch {
    return null;
  }
}

async function seedRushees(cycleId: string) {
  // Alternate so the 100 + 100 portraits are used exactly once each.
  const people = Array.from({ length: COUNTS.rushees }, (_, i) =>
    person("rushee", i + 1, i % 2 === 0 ? "female" : "male"),
  );
  const userIds = await inBatches(people, 10, createPerson);

  const rows = must(
    await db
      .from("rushees")
      .insert(
        userIds.map((user_id) => ({
          cycle_id: cycleId,
          user_id,
          year: faker.helpers.weightedArrayElement(YEARS),
          major: faker.helpers.arrayElement(MAJORS),
          registration_photo_path: null,
          prior_rushee_ids: [],
          created_at: new Date(Date.now() - faker.number.int({ min: 3, max: 14 * 24 * 60 }) * 60_000).toISOString(),
        })),
      )
      .select("id, user_id"),
    "rushees",
  );
  const idByUser = new Map(rows.map((r) => [r.user_id, r.id]));
  const rusheeIds = userIds.map((u) => idByUser.get(u)!);

  must(
    await db.from("rushee_pipeline").insert(
      rusheeIds.map((rushee_id) => ({
        rushee_id, current_round: 2, internal_status: "active" as const, cut_after_round: null, votable_overrides: [],
      })),
    ),
    "pipeline",
  );
  must(
    await db.from("rushee_releases").insert(
      rusheeIds.map((rushee_id) => ({
        rushee_id, released_status: "registered" as const, released_round: 2,
        title: TEMPLATES.registered.title, message: TEMPLATES.registered.body, released_by: null,
      })),
    ),
    "releases",
  );

  let uploaded = 0;
  await inBatches(rusheeIds, 10, async (rusheeId, i) => {
    if (i + 1 >= NO_PHOTO_FROM) return;
    const buf = await portrait(people[i].sex, Math.floor(i / 2));
    if (!buf) return;
    const objectPath = `${cycleId}/${rusheeId}/registration-seed.jpg`;
    const problem = await putPhoto(db.storage, objectPath, await photoFiles(buf));
    if (problem) throw new Error(`photo ${objectPath}: ${problem}`);
    must(await db.from("rushees").update({ registration_photo_path: objectPath }).eq("id", rusheeId), "photo path");
    uploaded++;
  });

  console.log(`  ${rusheeIds.length} rushees, ${uploaded} with photos`);
  return { rusheeIds, sexes: people.map((p) => p.sex) };
}

// ---------------------------------------------------------------------------
// Check-ins and votes
// ---------------------------------------------------------------------------

async function seedActivity(
  cycleId: string,
  { rusheeIds, sexes }: { rusheeIds: string[]; sexes: Sex[] },
  r1: { id: string; starts_at: string | null },
  r2: { id: string; starts_at: string | null },
  approved: { id: string }[],
  doorMemberId: string,
  doorMembers: { id: string }[],
) {
  // Some rushees stand out. A skewed weight makes the vote totals look like a real night.
  const popularity = new Map(rusheeIds.map((id) => [id, Math.pow(faker.number.float({ min: 0.05, max: 1 }), 3)]));

  const r1Attendees = faker.helpers.arrayElements(rusheeIds.slice(0, 190), 168).concat(rusheeIds.slice(190, 194));
  const r2Attendees = faker.helpers.arrayElements(r1Attendees, 88).concat(
    faker.helpers.arrayElements(rusheeIds.filter((id) => !r1Attendees.includes(id)), 8),
  );

  const checkIns = (round: number, eventId: string, attendees: string[], from: string, spanMinutes: number) =>
    attendees.map((rushee_id) => {
      const manual = faker.datatype.boolean({ probability: 0.06 });
      return {
        event_id: eventId,
        rushee_id,
        method: manual ? ("manual" as const) : ("self" as const),
        checked_in_by: manual ? doorMemberId : null,
        photo_path: manual ? null : `${cycleId}/${rushee_id}/checkin-${round}-seed.jpg`,
        created_at: addMinutes(from, faker.number.int({ min: -10, max: spanMinutes })),
      };
    });

  // Tonight's check-ins happened in the last 90 minutes, whatever time the seed runs.
  const r2From = addMinutes(new Date().toISOString(), -90);
  const rows = [
    ...checkIns(1, r1.id, r1Attendees, r1.starts_at!, 75),
    ...checkIns(2, r2.id, r2Attendees, r2From, 85),
  ];
  let selfies = 0;
  await inBatches(rows.filter((c) => c.photo_path), 10, async (c) => {
    const i = rusheeIds.indexOf(c.rushee_id);
    const buf = await portrait(sexes[i], Math.floor(i / 2));
    if (!buf) return; // the gallery falls back to the registration photo
    const problem = await putPhoto(db.storage, c.photo_path!, await fakeSelfie(buf, c.event_id === r1.id ? 1 : 2));
    if (problem) throw new Error(`selfie ${c.photo_path}: ${problem}`);
    selfies++;
  });
  must(await db.from("check_ins").insert(rows), "check-ins");
  // Two actives work the door, so the Door tab can be tried.
  must(
    await db.from("door_actives").insert(doorMembers.map((m) => ({ cycle_id: cycleId, member_id: m.id, added_by: doorMemberId }))),
    "door actives",
  );

  const castVotes = (eventId: string, attendees: string[], voters: { id: string }[]) => {
    const weighted = attendees.map((id) => ({ value: id, weight: popularity.get(id)! }));
    const rows: Tables["votes"]["Insert"][] = [];
    for (const voter of voters) {
      const tally = new Map<string, number>();
      for (let k = 0; k < 3; k++) {
        const pick = faker.helpers.weightedArrayElement(weighted);
        tally.set(pick, (tally.get(pick) ?? 0) + 1);
      }
      for (const [rushee_id, count] of tally) rows.push({ event_id: eventId, voter_member_id: voter.id, rushee_id, count });
    }
    return rows;
  };

  const r1Voters = faker.helpers.arrayElements(approved, 49);
  const r2Voters = faker.helpers.arrayElements(approved, 31);
  const r1Votes = castVotes(r1.id, r1Attendees, r1Voters);
  const r2Votes = castVotes(r2.id, r2Attendees, r2Voters);
  must(await db.from("votes").insert(r1Votes), "r1 votes");
  must(await db.from("votes").insert(r2Votes), "r2 votes");

  console.log(
    `  Check-ins: ${r1Attendees.length} at Meet the Chapter, ${r2Attendees.length} so far at Social Night, ${selfies} selfies\n` +
      `  Votes: ${r1Voters.length} voters at Meet the Chapter (closed), ${r2Voters.length} so far at Social Night (open)`,
  );
}

// This cycle is in Round 2, before anyone can apply. Test cycles have applications.
// Phase 6: rooms and slots.
// Phase 7: evaluations (rubric from docs/rubric.md).  Phase 8: deliberation.  Phase 9: bids and calls.

async function main() {
  const { count } = await db.from("profiles").select("*", { count: "exact", head: true }).like("email", "seed.%");
  if (count) {
    console.log(`Already seeded (${count} seed users). Run "pnpm db:reset" to start over.`);
    return;
  }
  console.log(`Seeding ${url}`);
  const { approved, adminMemberId, doorMembers } = await seedMembers();
  const { cycleId, r1, r2 } = await seedCycles();
  const seeded = await seedRushees(cycleId);
  await seedActivity(cycleId, seeded, r1, r2, approved, adminMemberId, doorMembers);
  console.log("Done. Run `pnpm dev:local` and use the Dev panel to switch accounts.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

import "server-only";
import { Faker, base, en } from "@faker-js/faker";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Enums, TablesInsert } from "@/lib/database.types";
import {
  DOOR_ACTIVE,
  FIXED_ACTIVES,
  FIXED_PERSONAS,
  FIXED_RUSHEES,
  PERSONA_DOMAIN,
  RUSH_SCHEDULE,
  STAGES,
  STAGE_INFO,
  readConfig,
  type CreateInput,
  type PersonaKind,
  type Stage,
  type TestConfig,
} from "./config";
import { byScore, planCut } from "@/lib/cuts";
import { fakePdf } from "@/lib/fake-pdf";
import { fakeSelfie, photoFiles, putPhoto, smallPath } from "@/lib/photo-files";
import { fromLocalInput } from "@/lib/time";
import { EBOARD_ACTIVES, ROSTER, type RosterActive } from "./roster";

// Fills and advances test cycles. Runs with the service role, so callers must
// check that the signed in user is a real admin (the server actions do, and the
// database functions they call first refuse anyone else).
//
// Everything random is derived from the cycle's seed, so the same seed and sizes
// produce the same people, attendance and votes every time.

type Db = SupabaseClient<Database>;

function must<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as NonNullable<T>;
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map((item, j) => fn(item, i + j)))));
  }
  return out;
}

const chunk = <T,>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

// Deterministic number in [0, 1) from any list of parts.
function unit(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  h += 0x6d2b79f5;
  let t = h;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function seededFaker(...parts: (string | number)[]) {
  const f = new Faker({ locale: [en, base] });
  f.seed(Math.floor(unit(...parts) * 2 ** 31));
  return f;
}

// ---------------------------------------------------------------------------
// Time: Los Angeles wall clock times, stored as UTC
// ---------------------------------------------------------------------------

const la = (wallClock: string) => fromLocalInput(wallClock)!;
const stageNow = (stage: Stage) => la(STAGE_INFO[stage].now);
const addMinutes = (iso: string, m: number) => new Date(new Date(iso).getTime() + m * 60_000).toISOString();

// ---------------------------------------------------------------------------
// People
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

type Sex = "female" | "male";

type PersonaSpec = {
  key: string | null;
  kind: PersonaKind;
  label: string | null;
  sort: number;
  email: string;
  sex: Sex;
  fullName: string | null;
  preferredName: string | null;
  pronouns: string | null;
  phone: string | null;
  year: string;
  major: string;
  newInitiate: boolean;
};

// Real actives for a cycle. The fixed scenarios go to people who are not on e-board,
// so their label can stay the scenario. E-board fills the next places, then everyone
// else in seeded order.
function pickActives(seed: number, count: number): { fixed: Record<string, RosterActive>; bulk: RosterActive[] } {
  const others = ROSTER.filter((a) => !a.position)
    .map((a) => ({ a, order: unit(seed, "active", a.name) }))
    .sort((x, y) => x.order - y.order)
    .map((x) => x.a);
  const [typical, voted] = others.filter((a) => !a.nib);
  const nib = others.find((a) => a.nib)!;
  const rest = others.filter((a) => a !== typical && a !== voted && a !== nib).slice(0, Math.max(0, count - FIXED_ACTIVES - EBOARD_ACTIVES.length));
  return {
    fixed: { "active-typical": typical, "active-voted": voted, "active-new-initiate": nib },
    bulk: [...EBOARD_ACTIVES.slice(0, count - FIXED_ACTIVES), ...rest.sort((x, y) => ROSTER.indexOf(x) - ROSTER.indexOf(y))],
  };
}

// Puts a real name on an active. Nothing else about a real person is made up.
const asRealActive = (spec: PersonaSpec, a: RosterActive): PersonaSpec => ({
  ...spec,
  fullName: a.name,
  preferredName: null,
  pronouns: null,
  phone: null,
  label: spec.label ?? a.position,
  newInitiate: a.nib,
});

function buildPeople(cycleId: string, input: CreateInput): PersonaSpec[] {
  const f = seededFaker(input.seed, "people");
  const code = cycleId.replace(/-/g, "").slice(0, 6);
  const people: PersonaSpec[] = [];
  const actives = pickActives(input.seed, input.actives);

  const make = (key: string | null, kind: PersonaKind, label: string | null, localPart: string): PersonaSpec => {
    const sort = people.length;
    const sex: Sex = sort % 2 === 0 ? "female" : "male";
    const first = f.person.firstName(sex);
    const pronouns = f.helpers.maybe(() => (sex === "female" ? "she/her" : "he/him"), { probability: 0.5 }) ?? null;
    return {
      key,
      kind,
      label,
      sort,
      email: `${localPart}.${code}@${PERSONA_DOMAIN}`,
      sex,
      fullName: `${first} ${f.person.lastName()}`,
      preferredName: f.helpers.maybe(() => f.person.firstName(sex), { probability: 0.1 }) ?? null,
      pronouns,
      phone: f.helpers.replaceSymbols("(310) 555-####"),
      year: f.helpers.weightedArrayElement(YEARS),
      major: f.helpers.arrayElement(MAJORS),
      newInitiate: false,
    };
  };

  for (const p of FIXED_PERSONAS) {
    const spec = make(p.key, p.kind, p.label, p.key);
    if (p.key === "rushee-long-name") {
      Object.assign(spec, {
        fullName: "Maximiliana Alessandra Okonkwo-Vanderbilt de la Cruz",
        preferredName: "Max",
        pronouns: "she/they",
        major: "Statistics and Data Science",
      });
    }
    if (p.kind === "new_user") Object.assign(spec, { fullName: null, preferredName: null, pronouns: null, phone: null });
    people.push(actives.fixed[p.key] ? asRealActive(spec, actives.fixed[p.key]) : spec);
  }
  const pad = (n: number) => String(n).padStart(3, "0");
  for (let i = 1; i <= input.rushees - FIXED_RUSHEES; i++) people.push(make(null, "rushee", null, `rushee${pad(i)}`));
  actives.bulk.forEach((a, i) => people.push(asRealActive(make(null, "active", null, `active${pad(i + 1)}`), a)));
  return people;
}

// randomuser.me portraits, kept in memory for the life of the server process.
const portraitCache = new Map<string, Buffer | null>();
async function portrait(sex: Sex, n: number): Promise<Buffer | null> {
  const kind = sex === "female" ? "women" : "men";
  const id = `${kind}-${n % 100}`;
  if (portraitCache.has(id)) return portraitCache.get(id)!;
  let buf: Buffer | null = null;
  try {
    const res = await fetch(`https://randomuser.me/api/portraits/${kind}/${n % 100}.jpg`, { signal: AbortSignal.timeout(6000) });
    if (res.ok) buf = Buffer.from(await res.arrayBuffer());
  } catch {
    buf = null;
  }
  portraitCache.set(id, buf);
  return buf;
}

export type PopulateResult = { personas: number; rushees: number; actives: number; photos: number; released: string[] };

// Creates every persona's account, profile and role, then moves the cycle to input.stage.
export async function populate(
  db: Db,
  cycleId: string,
  input: CreateInput,
  { photos: withPhotos = true }: { photos?: boolean } = {},
): Promise<PopulateResult> {
  const people = buildPeople(cycleId, input);

  // 1. Reserve the emails. The auth trigger only accepts @dsp.test addresses listed here.
  const reserved = must(
    await db
      .from("test_personas")
      .insert(people.map((p) => ({ cycle_id: cycleId, email: p.email, kind: p.kind, persona_key: p.key, label: p.label, sort: p.sort })))
      .select("id, email"),
    "reserve personas",
  );
  const reservationId = new Map(reserved.map((r) => [r.email, r.id]));

  // 2. Accounts.
  const userIds = await inBatches(people, 10, async (p) => {
    const { data, error } = await db.auth.admin.createUser({ email: p.email, email_confirm: true });
    if (error) throw new Error(`create ${p.email}: ${error.message}`);
    return data.user.id;
  });
  const userOf = new Map(people.map((p, i) => [p.email, userIds[i]]));

  must(
    await db.from("test_personas").upsert(
      people.map((p) => ({
        id: reservationId.get(p.email)!,
        cycle_id: cycleId,
        email: p.email,
        kind: p.kind,
        persona_key: p.key,
        label: p.label,
        sort: p.sort,
        user_id: userOf.get(p.email)!,
      })),
    ),
    "link personas",
  );

  // 3. Profiles. New users have no name yet, like a real first sign in.
  must(
    await db.from("profiles").upsert(
      people.map((p) => ({
        user_id: userOf.get(p.email)!,
        email: p.email,
        full_name: p.fullName,
        preferred_name: p.preferredName,
        pronouns: p.pronouns,
        phone: p.phone,
        is_test: true,
      })),
    ),
    "profiles",
  );

  // 4. Members.
  const now = new Date().toISOString();
  const memberRows: TablesInsert<"members">[] = people
    .filter((p) => p.kind === "active" || p.kind === "pending")
    .map((p) => ({
      user_id: userOf.get(p.email)!,
      role: "active",
      status: p.kind === "active" ? "approved" : "pending",
      approved_at: p.kind === "active" ? now : null,
      is_new_initiate: p.newInitiate,
    }));
  if (memberRows.length) must(await db.from("members").insert(memberRows), "members");

  // 5. Rushees, a hidden pipeline row and a released "registered" status each.
  const rusheePeople = people.filter((p) => p.kind === "rushee");
  const rows = must(
    await db
      .from("rushees")
      .insert(
        rusheePeople.map((p) => ({
          cycle_id: cycleId,
          user_id: userOf.get(p.email)!,
          year: p.year,
          major: p.major,
          created_at: new Date(new Date(stageNow("registration")).getTime() - Math.floor(unit(input.seed, "reg", p.sort) * 10 * 24 * 60) * 60_000).toISOString(),
        })),
      )
      .select("id, user_id"),
    "rushees",
  );
  const rusheeOf = new Map(rows.map((r) => [r.user_id, r.id]));
  const template = must(
    await db.from("status_templates").select("title, body").eq("cycle_id", cycleId).eq("status", "registered").single(),
    "template",
  );
  must(await db.from("rushee_pipeline").insert(rows.map((r) => ({ rushee_id: r.id, current_round: 1 }))), "pipeline");
  must(
    await db.from("rushee_releases").insert(
      rows.map((r) => ({ rushee_id: r.id, released_status: "registered" as const, released_round: 2, title: template.title, message: template.body, released_at: stageNow("registration") })),
    ),
    "releases",
  );

  // 6. Photos. The no-photo persona and about 1 in 20 others skip it.
  let photos = 0;
  await inBatches(rusheePeople, 10, async (p) => {
    if (!withPhotos) return;
    if (p.key === "rushee-no-photo" || (p.key === null && unit(input.seed, "nophoto", p.sort) < 0.05)) return;
    const buf = await portrait(p.sex, p.sort);
    if (!buf) return;
    const rusheeId = rusheeOf.get(userOf.get(p.email)!)!;
    const objectPath = `${cycleId}/${rusheeId}/registration-test.jpg`;
    if (await putPhoto(db.storage, objectPath, await photoFiles(buf))) return;
    must(await db.from("rushees").update({ registration_photo_path: objectPath }).eq("id", rusheeId), "photo path");
    photos++;
  });

  // 7. One active works the door.
  const doorUser = userOf.get(people.find((p) => p.key === DOOR_ACTIVE)!.email)!;
  const doorMember = must(await db.from("members").select("id").eq("user_id", doorUser).single(), "door active");
  must(await db.from("door_actives").insert({ cycle_id: cycleId, member_id: doorMember.id }), "door");

  await saveConfig(db, cycleId, { rushees: input.rushees, actives: input.actives, seed: input.seed, stage: "registration", live_fill: 0.5, now: stageNow("registration"), selfies: withPhotos });
  const { released } = await setStage(db, cycleId, input.stage);

  return { personas: people.length, rushees: rusheePeople.length, actives: input.actives, photos, released };
}

// ---------------------------------------------------------------------------
// Loading a cycle
// ---------------------------------------------------------------------------

type RusheeState = {
  id: string;
  sort: number;
  key: string | null;
  pop: number;
  currentRound: number;
  status: Enums<"rushee_internal_status">;
  cutAfter: number | null;
};
type Voter = { memberId: string; sort: number; key: string | null };
type EventRow = { id: string; round_number: number; voting_enabled: boolean; vote_budget: number; voting_state: Enums<"voting_state"> };

type World = {
  cycleId: string;
  config: TestConfig;
  events: Map<number, EventRow>;
  rushees: RusheeState[];
  voters: Voter[];
};

const POPULARITY: Record<string, number> = {
  "rushee-strong": 1,
  "rushee-typical": 0.45,
  "rushee-cut": 0,
  "rushee-cut2": 0.2,
  "rushee-no-show": 0,
  "rushee-no-photo": 0.3,
  "rushee-long-name": 0.3,
};

async function load(db: Db, cycleId: string): Promise<World> {
  const cycle = must(await db.from("cycles").select("id, is_test, status, test_config").eq("id", cycleId).single(), "cycle");
  if (!cycle.is_test || cycle.status !== "active") throw new Error("Not an active test cycle");
  const config = readConfig(cycle.test_config);

  const events = must(
    await db.from("events").select("id, round_number, voting_enabled, vote_budget, voting_state").eq("cycle_id", cycleId),
    "events",
  );

  type Row = {
    kind: PersonaKind;
    persona_key: string | null;
    sort: number;
    profiles: {
      members: { id: string; status: string } | null;
      rushees: { id: string; rushee_pipeline: { current_round: number; internal_status: Enums<"rushee_internal_status">; cut_after_round: number | null } | null }[];
    } | null;
  };
  const personas = must(
    await db
      .from("test_personas")
      .select("kind, persona_key, sort, profiles(members(id, status), rushees(id, rushee_pipeline(current_round, internal_status, cut_after_round)))")
      .eq("cycle_id", cycleId)
      .order("sort"),
    "personas",
  ) as unknown as Row[];

  const rushees: RusheeState[] = [];
  const voters: Voter[] = [];
  for (const p of personas) {
    const r = p.profiles?.rushees?.[0];
    if (r?.rushee_pipeline) {
      rushees.push({
        id: r.id,
        sort: p.sort,
        key: p.persona_key,
        pop: p.persona_key && p.persona_key in POPULARITY ? POPULARITY[p.persona_key] : Math.pow(unit(config.seed, "pop", p.sort), 3),
        currentRound: r.rushee_pipeline.current_round,
        status: r.rushee_pipeline.internal_status,
        cutAfter: r.rushee_pipeline.cut_after_round,
      });
    }
    const m = p.profiles?.members;
    if (p.kind === "active" && m?.status === "approved") voters.push({ memberId: m.id, sort: p.sort, key: p.persona_key });
  }

  return { cycleId, config, events: new Map(events.map((e) => [e.round_number, e])), rushees, voters };
}

async function saveConfig(db: Db, cycleId: string, config: TestConfig, registrationOpen?: boolean) {
  must(
    await db
      .from("cycles")
      .update({ test_config: config, ...(registrationOpen === undefined ? {} : { registration_open: registrationOpen }) })
      .eq("id", cycleId),
    "save config",
  );
}

// ---------------------------------------------------------------------------
// Rounds
// ---------------------------------------------------------------------------

function attends(w: World, r: RusheeState, round: number): boolean {
  if (round >= 3 && !(r.status === "active" && r.currentRound >= round)) return false;
  switch (r.key) {
    case "rushee-no-show":
      return false;
    case "rushee-strong":
    case "rushee-typical":
    case "rushee-long-name":
      return true;
    case "rushee-cut":
      return round <= 2;
    case "rushee-cut2":
      return round <= 3;
  }
  const u = unit(w.config.seed, "attend", round, r.sort);
  if (round === 1) return u < 0.85;
  if (round === 2) return u < 0.35 + 0.6 * r.pop;
  return u < 0.92;
}

// When in the night a rushee arrives, 0 to 1. Partial rounds include early arrivals only.
// The typical rushee arrives last, so you can test check-in as them.
function arrival(w: World, r: RusheeState, round: number) {
  if (r.key === "rushee-typical") return 0.999;
  if (r.key === "rushee-strong") return 0.02;
  return unit(w.config.seed, "arrive", round, r.sort);
}

function checkinCode(seed: number, round: number) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, (_, i) => chars[Math.floor(unit(seed, "code", round, i) * chars.length)]).join("");
}

// Adds check-ins and votes for one round, up to `fill` of the night (1 = finished).
// Never removes anything and never adds votes for a voter who already voted, so it
// is safe to run again and will not overwrite votes you cast yourself as a persona.
async function fillRound(db: Db, w: World, round: number, fill: number, live: boolean, now: string) {
  const event = w.events.get(round);
  if (!event) return { checkIns: 0, votes: 0 };
  const start = la(RUSH_SCHEDULE[round].start);
  const nowMs = new Date(now).getTime();

  const doors = w.voters.filter((v) => v.key === null);
  const checkIns = w.rushees
    .filter((r) => attends(w, r, round) && arrival(w, r, round) < fill)
    .map((r) => {
      const a = arrival(w, r, round);
      const manual = doors.length > 0 && unit(w.config.seed, "manual", round, r.sort) < 0.06;
      const at = Math.min(new Date(start).getTime() + (-10 + a * 100) * 60_000, nowMs - 60_000);
      return {
        event_id: event.id,
        rushee_id: r.id,
        method: manual ? ("manual" as const) : ("self" as const),
        photo_path: manual || round > 3 ? null : `${w.cycleId}/${r.id}/checkin-${round}-test.jpg`,
        checked_in_by: manual ? doors[Math.floor(unit(w.config.seed, "door", round, r.sort) * doors.length)].memberId : null,
        created_at: new Date(at).toISOString(),
      };
    });
  // Selfies for people who were not checked in yet. If one cannot be made, the gallery
  // falls back to the registration photo.
  if (w.config.selfies !== false) {
    const had = new Set(must(await db.from("check_ins").select("rushee_id").eq("event_id", event.id), "checked in").map((c) => c.rushee_id));
    const sortOf = new Map(w.rushees.map((r) => [r.id, r.sort]));
    await inBatches(checkIns.filter((c) => c.photo_path && !had.has(c.rushee_id)), 10, async (c) => {
      const sort = sortOf.get(c.rushee_id)!;
      const buf = await portrait(sort % 2 === 0 ? "female" : "male", sort);
      if (buf) await putPhoto(db.storage, c.photo_path!, await fakeSelfie(buf, round));
    });
  }
  for (const part of chunk(checkIns, 500)) {
    must(await db.from("check_ins").upsert(part, { onConflict: "event_id,rushee_id", ignoreDuplicates: true }), "check-ins");
  }

  // If an admin already closed this round on the Rounds screen, its votes are final.
  if (!event.voting_enabled || event.voting_state === "closed") return { checkIns: checkIns.length, votes: 0 };

  const attendees = must(await db.from("check_ins").select("rushee_id").eq("event_id", event.id), "attendees").map((c) => c.rushee_id);
  if (attendees.length === 0) return { checkIns: checkIns.length, votes: 0 };
  const already = new Set(must(await db.from("votes").select("voter_member_id").eq("event_id", event.id), "voters").map((v) => v.voter_member_id));
  const pop = new Map(w.rushees.map((r) => [r.id, r.pop]));
  const weighted = attendees.map((id) => ({ value: id, weight: (pop.get(id) ?? 0.1) + 0.02 }));

  const votes: TablesInsert<"votes">[] = [];
  for (const v of w.voters) {
    if (already.has(v.memberId)) continue;
    if (live && (v.key === "active-typical" || v.key === "active-new-initiate")) continue;
    const votes_now = v.key === "active-voted" || unit(w.config.seed, "votes", round, v.sort) < (live ? fill * 0.9 : 0.95);
    if (!votes_now) continue;
    const f = seededFaker(w.config.seed, "picks", round, v.sort);
    const tally = new Map<string, number>();
    for (let k = 0; k < event.vote_budget; k++) {
      const pick = f.helpers.weightedArrayElement(weighted);
      tally.set(pick, (tally.get(pick) ?? 0) + 1);
    }
    for (const [rushee_id, count] of tally) votes.push({ event_id: event.id, voter_member_id: v.memberId, rushee_id, count });
  }
  for (const part of chunk(votes, 500)) must(await db.from("votes").insert(part), "votes");
  return { checkIns: checkIns.length, votes: votes.length };
}

// Who the scenarios need in or out of each cut, whatever their votes.
const SCENARIO_CUTS: Record<1 | 2, Record<string, boolean>> = {
  1: { "rushee-strong": true, "rushee-typical": true, "rushee-cut2": true, "rushee-cut": false },
  2: { "rushee-strong": true, "rushee-typical": true, "rushee-cut2": false },
};

// Makes a cut through the same database function the cut screen uses: about 45% advance,
// and a tie at the cutoff is settled by hand, here in favor of the more popular. Leaves a
// cut an admin already made alone.
async function makeCut(db: Db, w: World, cut: 1 | 2) {
  const existing = must(await db.from("cuts").select("id").eq("cycle_id", w.cycleId).eq("cut_number", cut), "cuts");
  if (existing.length) return undefined;
  const person = new Map(w.rushees.map((r) => [r.id, r]));
  const rows = must(await db.rpc("test_cycle_scores", { p_cycle_id: w.cycleId, p_cut: cut }), "scores")
    .map((s) => ({ id: s.rushee_id, score: s.score }))
    .sort((a, b) => byScore(a, b) || person.get(b.id)!.pop - person.get(a.id)!.pop || person.get(a.id)!.sort - person.get(b.id)!.sort);
  const cutoff = Math.max(1, Math.round(rows.length * 0.45));
  const byHand = new Map<string, boolean>();
  for (const r of rows) {
    const set = SCENARIO_CUTS[cut][person.get(r.id)!.key ?? ""];
    if (set !== undefined) byHand.set(r.id, set);
  }
  rows.forEach((r, i) => {
    if (!byHand.has(r.id) && planCut(rows, cutoff, byHand).rows[i].choice === "undecided") byHand.set(r.id, i < cutoff);
  });
  const plan = planCut(rows, cutoff, byHand);
  must(
    await db.rpc("test_cycle_cut", {
      p_cycle_id: w.cycleId,
      p_cut: cut,
      p_advance: plan.rows.filter((r) => r.choice === "in").map((r) => r.row.id),
      p_by_hand: [...byHand.keys()],
    }),
    `cut ${cut}`,
  );
  return { advanced: plan.in, cut: plan.out };
}

// Returns the cut's id if this released it, so the caller can send its emails.
async function releaseCut(db: Db, w: World, cut: 1 | 2, at: string) {
  const row = must(await db.from("cuts").select("id, released_at").eq("cycle_id", w.cycleId).eq("cut_number", cut).single(), "cut");
  if (row.released_at) return undefined;
  return must(await db.rpc("test_cycle_release", { p_cycle_id: w.cycleId, p_cut: cut, p_at: at }), `release ${cut}`);
}

// Applications from people who made Cut 2: about 70% submitted, 15% started, the rest not.
// The strong candidate has applied and the typical rushee has not, so you can try the form
// as them. Never touches an application that already exists.
async function fillApplications(db: Db, w: World, now: string) {
  const invited = w.rushees.filter((r) => r.status === "active" && r.currentRound >= 4 && r.key !== "rushee-typical");
  const plan = invited
    .map((r) => ({ r, u: r.key === "rushee-strong" ? 0 : unit(w.config.seed, "apply", r.sort) }))
    .filter((x) => x.u < 0.85);
  if (!plan.length) return;
  const questions = must(await db.from("application_questions").select("id").eq("cycle_id", w.cycleId).order("sort_order"), "questions");
  const had = new Set(must(await db.from("applications").select("rushee_id, rushees!inner(cycle_id)").eq("rushees.cycle_id", w.cycleId), "applications").map((a) => a.rushee_id));
  await inBatches(plan.filter((x) => !had.has(x.r.id)), 10, async ({ r, u }) => {
    const done = u < 0.7;
    const f = seededFaker(w.config.seed, "answers", r.sort);
    const answers = Object.fromEntries(questions.slice(0, done ? undefined : 1).map((q) => [q.id, f.lorem.paragraphs({ min: 1, max: 2 }, "\n\n").slice(0, 1200)]));
    const app = must(await db.from("applications").insert({ rushee_id: r.id, answers }).select("id").single(), "application");
    if (!done) return;
    for (const kind of ["resume", "transcript"] as const) {
      const path = `${w.cycleId}/${r.id}/${kind}-${crypto.randomUUID()}.pdf`;
      const pdf = fakePdf(`Test ${kind}`);
      must(await db.storage.from(`${kind}s`).upload(path, pdf, { contentType: "application/pdf" }), kind);
      must(await db.from("application_files").insert({ application_id: app.id, kind, storage_path: path, file_name: `${kind}.pdf`, size_bytes: pdf.length }), kind);
    }
    const at = new Date(new Date(now).getTime() - Math.floor(unit(w.config.seed, "submitted", r.sort) * 480) * 60_000).toISOString();
    must(await db.from("applications").update({ status: "submitted", submitted_at: at }).eq("id", app.id), "submit");
  });
}

async function scheduleEvents(db: Db, w: World, stage: Stage) {
  const info = STAGE_INFO[stage];
  for (const [round, event] of w.events) {
    const plan = RUSH_SCHEDULE[round];
    const live = round === info.liveRound;
    const done = info.doneRounds.includes(round);
    const starts = la(plan.start);
    must(
      await db
        .from("events")
        .update({
          starts_at: starts,
          ends_at: addMinutes(starts, plan.minutes),
          location: plan.location,
          voting_state: !event.voting_enabled ? "not_started" : done ? "closed" : live ? "open" : "not_started",
          checkin_open: live,
          checkin_code: live ? checkinCode(w.config.seed, round) : null,
        })
        .eq("id", event.id),
      "schedule",
    );
  }
}

export type StageResult = {
  stage: Stage;
  checkIns: number;
  votes: number;
  cuts: { cut: 1 | 2; advanced: number; out: number }[];
  // Cuts released on the way. Their emails are queued, not sent.
  released: string[];
};

// Moves a test cycle forward to `target`: sets the clock to that day, then plays every
// step on the way in order. Stages only move forward; delete and recreate to go back.
export async function setStage(db: Db, cycleId: string, target: Stage): Promise<StageResult> {
  let w = await load(db, cycleId);
  const from = STAGES.indexOf(w.config.stage);
  const to = STAGES.indexOf(target);
  const result: StageResult = { stage: target, checkIns: 0, votes: 0, cuts: [], released: [] };
  const fresh = !w.rushees.some((r) => r.currentRound > 1 || r.cutAfter !== null) && from === 0;
  if (to < from) throw new Error("Stages only move forward. Delete this cycle and create a new one to start over.");
  if (to === from && !fresh) return result;

  const info = STAGE_INFO[target];
  const now = stageNow(target);
  const reaches = (s: Stage) => to >= STAGES.indexOf(s);
  const finished = fresh ? [] : STAGE_INFO[w.config.stage].doneRounds;
  await scheduleEvents(db, w, target);

  const play = async (round: number, fill: number, live: boolean) => {
    const res = await fillRound(db, w, round, fill, live, now);
    result.checkIns += res.checkIns;
    result.votes += res.votes;
  };
  const finish = async (round: number) => {
    if (info.doneRounds.includes(round) && !finished.includes(round)) await play(round, 1, false);
  };
  const cutAndRelease = async (cut: 1 | 2) => {
    if (reaches(`cut${cut}`)) {
      const made = await makeCut(db, w, cut);
      if (made) result.cuts.push({ cut, advanced: made.advanced, out: made.cut });
    }
    if (reaches(`release${cut}`)) {
      const id = await releaseCut(db, w, cut, stageNow(`release${cut}`));
      if (id) result.released.push(id);
    }
    // Who is still in has changed. Keep the events as first loaded: scheduleEvents has closed
    // the later rounds by now, and only a round an admin closed should get no more votes.
    w = { ...(await load(db, cycleId)), events: w.events };
  };

  await finish(1);
  if (reaches("round2")) {
    const bump = w.rushees.filter((r) => r.status === "active" && r.currentRound < 2);
    if (bump.length) {
      must(
        await db.from("rushee_pipeline").upsert(bump.map((r) => ({ rushee_id: r.id, current_round: 2, internal_status: r.status, cut_after_round: r.cutAfter }))),
        "round 2",
      );
    }
  }
  await finish(2);
  await cutAndRelease(1);
  await finish(3);
  await cutAndRelease(2);

  const fill = 0.5;
  if (info.liveRound) await play(info.liveRound, fill, true);
  if (reaches("aftermath")) await fillApplications(db, w, now);

  await saveConfig(db, cycleId, { ...w.config, stage: target, live_fill: fill, now }, target === "registration");
  return result;
}

// More of the live round happens: about a quarter of the night's check-ins and votes.
export async function simulateLive(db: Db, cycleId: string) {
  const w = await load(db, cycleId);
  const round = STAGE_INFO[w.config.stage].liveRound;
  if (!round) throw new Error("No event is live. Move to a live round first.");
  const fill = Math.min(1, w.config.live_fill + 0.25);
  const res = await fillRound(db, w, round, fill, true, w.config.now ?? new Date().toISOString());
  await saveConfig(db, cycleId, { ...w.config, live_fill: fill });
  return { ...res, fill };
}

// Storage objects for a test cycle. The database function deletes the rows.
export async function removeTestFiles(db: Db, cycleId: string) {
  const cycle = must(await db.from("cycles").select("is_test").eq("id", cycleId).single(), "cycle");
  if (!cycle.is_test) throw new Error("Not a test cycle");
  const paths = new Set<string>();
  for (const r of must(await db.from("rushees").select("registration_photo_path").eq("cycle_id", cycleId), "photo paths")) {
    if (r.registration_photo_path) paths.add(r.registration_photo_path);
  }
  for (let from = 0; ; from += 1000) {
    const page = must(
      await db.from("check_ins").select("photo_path, events!inner(cycle_id)").eq("events.cycle_id", cycleId).not("photo_path", "is", null).order("id").range(from, from + 999),
      "selfie paths",
    );
    for (const c of page) paths.add(c.photo_path!);
    if (page.length < 1000) break;
  }
  const prefix = `${cycleId}/`;
  const mine = [...paths].filter((p) => p.startsWith(prefix));
  for (const part of chunk(mine.flatMap((p) => [p, smallPath(p)]), 100)) await db.storage.from("photos").remove(part);
  for (const kind of ["resumes", "transcripts"]) {
    const bucket = db.storage.from(kind);
    const folders = must(await bucket.list(cycleId, { limit: 1000 }), kind);
    const files = await inBatches(folders, 10, async (d) => must(await bucket.list(prefix + d.name), kind).map((f) => `${prefix}${d.name}/${f.name}`));
    for (const part of chunk(files.flat(), 100)) await bucket.remove(part);
  }
  return mine.length;
}

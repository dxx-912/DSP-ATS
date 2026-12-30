import { z } from "zod";

// Shared by the server engine and the admin UI. No server imports here.

export const PERSONA_DOMAIN = "dsp.test";

// A cut and its release are two stages, so the time between them can be tried too.
export const STAGES = ["registration", "round1", "round2", "cut1", "release1", "round3", "cut2", "release2", "aftermath"] as const;
export type Stage = (typeof STAGES)[number];

// Every test cycle runs on the dates of the January rush, one event a day.
// Los Angeles wall clock times.
export const RUSH_SCHEDULE: Record<number, { start: string; minutes: number; location: string }> = {
  1: { start: "2027-01-11T19:00", minutes: 120, location: "Ackerman Grand Ballroom" },
  2: { start: "2027-01-12T19:00", minutes: 150, location: "Kerckhoff Grand Salon" },
  3: { start: "2027-01-13T18:30", minutes: 120, location: "Korn Convocation Hall, Anderson" },
  4: { start: "2027-01-14T18:00", minutes: 180, location: "Sunset Canyon Recreation Center" },
  5: { start: "2027-01-15T10:00", minutes: 420, location: "Bunche Hall" },
};

// `now` is the simulated time at each stage, so the app behaves as if it were that day.
export const STAGE_INFO: Record<Stage, { label: string; detail: string; now: string; liveRound: number | null; doneRounds: number[] }> = {
  registration: {
    label: "Registration",
    detail: "It is January 10. Rushees are registering. Rush starts tomorrow.",
    now: "2027-01-10T12:00",
    liveRound: null,
    doneRounds: [],
  },
  round1: {
    label: "Meet the Chapter live",
    detail: "It is January 11. Registration is closed. Check-in and voting are open.",
    now: "2027-01-11T19:30",
    liveRound: 1,
    doneRounds: [],
  },
  round2: {
    label: "Social Night live",
    detail: "It is January 12. Round 1 votes are closed. Round 2 is happening now.",
    now: "2027-01-12T19:30",
    liveRound: 2,
    doneRounds: [1],
  },
  cut1: {
    label: "Cut 1 made, not released",
    detail: "It is late on January 12. Cut 1 is made. Rushees see nothing new yet.",
    now: "2027-01-12T22:00",
    liveRound: null,
    doneRounds: [1, 2],
  },
  release1: {
    label: "Cut 1 released",
    detail: "It is the morning of January 13. Portals are updated. Professional Night is tonight.",
    now: "2027-01-13T10:00",
    liveRound: null,
    doneRounds: [1, 2],
  },
  round3: {
    label: "Professional Night live",
    detail: "It is January 13. Only rushees who made Cut 1 are left. Round 3 is happening now.",
    now: "2027-01-13T19:00",
    liveRound: 3,
    doneRounds: [1, 2],
  },
  cut2: {
    label: "Cut 2 made, not released",
    detail: "It is late on January 13. Cut 2 is made. Rushees see nothing new yet.",
    now: "2027-01-13T22:00",
    liveRound: null,
    doneRounds: [1, 2, 3],
  },
  release2: {
    label: "Cut 2 released",
    detail: "It is the morning of January 14. Applications are open and Aftermath is tonight.",
    now: "2027-01-14T10:00",
    liveRound: null,
    doneRounds: [1, 2, 3],
  },
  aftermath: {
    label: "Aftermath live",
    detail: "It is January 14. Only rushees who made Cut 2 are left. Check-in is by code only. Most have applied.",
    now: "2027-01-14T18:30",
    liveRound: 4,
    doneRounds: [1, 2, 3],
  },
};

export const nextStage = (s: Stage): Stage | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

export type PersonaKind = "rushee" | "active" | "pending" | "new_user";

// Fixed personas. Every test cycle has these, with the same keys and roles, so
// the same scenario is always one tap away. Bulk personas fill out the rest.
export const FIXED_PERSONAS: { key: string; kind: PersonaKind; label: string }[] = [
  { key: "rushee-typical", kind: "rushee", label: "Typical rushee. Goes to everything, makes both cuts." },
  { key: "rushee-strong", kind: "rushee", label: "Strong candidate. Always makes the cut." },
  { key: "rushee-cut", kind: "rushee", label: "Goes to both open houses, cut at Cut 1." },
  { key: "rushee-cut2", kind: "rushee", label: "Goes to Rounds 1 to 3, cut at Cut 2." },
  { key: "rushee-no-photo", kind: "rushee", label: "Registered without a photo." },
  { key: "rushee-no-show", kind: "rushee", label: "Registered, never checks in." },
  { key: "rushee-long-name", kind: "rushee", label: "Very long name, nickname and pronouns." },
  { key: "active-typical", kind: "active", label: "Approved active. Has not voted in the live round." },
  { key: "active-voted", kind: "active", label: "Works the door. Already used every vote in the live round." },
  { key: "active-new-initiate", kind: "active", label: "NIB. Has not voted in the live round." },
  { key: "pending", kind: "pending", label: "Asked for active access. Not approved." },
  { key: "new-user", kind: "new_user", label: "Signed in once. No role yet, can register." },
];

// The three main ways to see a test cycle. Admin is your own account, the others
// step into a fixed persona.
export const TEST_VIEWS = ["admin", "active", "rushee"] as const;
export type TestView = (typeof TEST_VIEWS)[number];
export const VIEW_PERSONA: Record<Exclude<TestView, "admin">, string> = {
  active: "active-typical",
  rushee: "rushee-typical",
};

// Which view a my_test_context row is. Pending and new users are none of the three.
export function viewOf(mode: string, kind: PersonaKind | null): TestView | null {
  if (mode === "admin_focus") return "admin";
  return kind === "active" || kind === "rushee" ? kind : null;
}

// This persona is picked to work the door.
export const DOOR_ACTIVE = "active-voted";

export const FIXED_RUSHEES = FIXED_PERSONAS.filter((p) => p.kind === "rushee").length;
export const FIXED_ACTIVES = FIXED_PERSONAS.filter((p) => p.kind === "active").length;

// The actives maximum is the size of the real roster (roster.ts). A test keeps them equal.
export const LIMITS = { rushees: { min: 10, max: 300 }, actives: { min: 5, max: 79 } } as const;

export const createSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  rushees: z.coerce.number().int().min(LIMITS.rushees.min).max(LIMITS.rushees.max),
  actives: z.coerce.number().int().min(LIMITS.actives.min).max(LIMITS.actives.max),
  stage: z.enum(STAGES),
  seed: z.coerce.number().int().min(1).max(999_999),
});
export type CreateInput = z.infer<typeof createSchema>;

// Stored in cycles.test_config.
export type TestConfig = {
  rushees: number;
  actives: number;
  seed: number;
  stage: Stage;
  // How much of the live round has happened, 0 to 1. Simulate activity raises it.
  live_fill: number;
  // Simulated time, UTC. The app and the database use it as "now" for this cycle.
  // Missing on test cycles made before it existed: those run on real time.
  now?: string;
  // False when the cycle was made without photos, in tests.
  selfies?: boolean;
};

export function readConfig(raw: unknown): TestConfig {
  const c = (raw ?? {}) as Partial<TestConfig>;
  return {
    rushees: c.rushees ?? 0,
    actives: c.actives ?? 0,
    seed: c.seed ?? 1,
    stage: STAGES.includes(c.stage as Stage) ? (c.stage as Stage) : "registration",
    live_fill: typeof c.live_fill === "number" ? c.live_fill : 0.5,
    ...(typeof c.now === "string" ? { now: c.now } : {}),
    ...(c.selfies === false ? { selfies: false } : {}),
  };
}

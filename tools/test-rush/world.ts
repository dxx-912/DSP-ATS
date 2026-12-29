// What every part of a run shares: the run row, a clock that stops while paused, the
// record of what every seat did and saw, and the list of problems found.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { Pace, RusheePath, Seat } from "@/lib/test-rush/config";
import type { Actions, Session } from "./client";
import type { Local } from "./env";
import type { Mailpit } from "./mailpit";
import type { Metrics } from "./metrics";
import type { Person } from "./plan";

export type Service = SupabaseClient<Database>;

export class Stopped extends Error {
  constructor() {
    super("The run was stopped");
  }
}

// Day by day: Next day was pressed while the day was being played. What is left of the day
// stops, and the run moves on.
export class DayOver extends Error {
  constructor() {
    super("Next day was pressed");
  }
}

// Errors that end a part of the run on purpose, not crashes.
export const isEnd = (e: unknown) => e instanceof Stopped || e instanceof DayOver;

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

export type Timing = {
  registration: number;
  live: (round: number) => number;
  // How long the run waits for the person in a seat before going on without them.
  adminStep: number;
  cut: number;
  release: number;
  // A bot admin's pause before doing something, like a person reading the screen.
  think: number;
};

const MIN = 60_000;
const REAL_MINUTES: Record<number, number> = { 1: 120, 2: 150, 3: 120, 4: 180 };

export function timingFor(pace: Pace, quick = false): Timing {
  if (pace === "real") {
    return { registration: 30 * MIN, live: (r) => REAL_MINUTES[r] * MIN, adminStep: 10 * MIN, cut: 30 * MIN, release: 30 * MIN, think: 20_000 };
  }
  if (pace === "step" || quick) {
    return { registration: 40_000, live: () => 45_000, adminStep: 20_000, cut: 30_000, release: 20_000, think: 1_000 };
  }
  return { registration: 2 * MIN, live: () => 2.5 * MIN, adminStep: 40_000, cut: 2 * MIN, release: MIN, think: 3_000 };
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

export type Entry = { at: number; who: string; kind: string; ok: boolean; data?: Record<string, unknown> };
export type Check = { step: string; name: string; ok: boolean; detail?: string };
export type Problem = { at: number; area: string; message: string; detail?: string };

export type Bot = {
  person: Person;
  email: string;
  userId: string;
  session: Session;
  rusheeId?: string;
  memberId?: string;
  // What the bot did, and what it saw.
  did: Entry[];
  saw: Entry[];
};

export type RunRow = {
  id: string;
  seat: Seat;
  empty_seat: boolean;
  path: RusheePath;
  pace: Pace;
  paused: boolean;
  next_count: number;
  stop_requested: boolean;
  mode: "whole" | "days";
  day_seat: Seat | null;
  day_state: string | null;
  day_index: number;
  run_today_count: number;
  next_day_count: number;
};

const RUN_COLUMNS = "id, seat, empty_seat, path, pace, paused, next_count, stop_requested, mode, day_seat, day_state, day_index, run_today_count, next_day_count";

// One day of a day by day run, as the report lists it.
export type DayRecord = {
  index: number;
  date: string;
  label: string;
  rounds: number[];
  seat: Seat | null;
  played: boolean;
  startedAt?: number;
  endedAt?: number;
  note?: string;
  // What happened when Run today was pressed again on a played day.
  repeats?: { at: number; added: Record<string, number> }[];
};

export type World = {
  run: RunRow;
  seed: number;
  sizes: { rushees: number; actives: number };
  local: Local;
  appUrl: string;
  root: string;
  svc: Service;
  mail: Mailpit;
  metrics: Metrics;
  actions: Actions;
  timing: Timing;
  cycleId: string;
  code: string;
  events: Map<number, { id: string; name: string; starts_at: string; ends_at: string; location: string }>;
  admin: Bot;
  bots: Bot[];
  checks: Check[];
  problems: Problem[];
  stageLog: { stage: string; at: number; note: string }[];
  // The code shown at the door for each round, as the admin read it.
  doorCode: Map<number, string>;
  // Bots that did something in this stage, for the control bar.
  acted: Set<string>;
  // The stage the run is in, and every seat the person held, from when.
  stage: string;
  seatLog: { seat: Seat; empty: boolean; at: number; stage: string }[];
  newSession: (label: string) => Session;
  // Day by day only. The clock for each stage, the next_day_count the day started at, and
  // every day so far. `played` is every round whose event was played, in either mode.
  dayClock?: (stage: string) => string;
  dayEpoch?: number;
  days?: DayRecord[];
  played: Set<number>;
};

export const rusheeBots = (w: World) => w.bots.filter((b) => b.person.role === "rushee");
export const activeBots = (w: World) => w.bots.filter((b) => b.person.role === "active");
export const seatBot = (w: World, seat: Exclude<Seat, "admin">) => w.bots.find((b) => b.person.key === `you-${seat}`)!;

export function did(w: World, b: Bot | "admin", kind: string, ok: boolean, data?: Record<string, unknown>) {
  const bot = b === "admin" ? w.admin : b;
  bot.did.push({ at: Date.now(), who: bot.person.local, kind, ok, data });
  w.acted.add(bot.userId);
}

export function saw(w: World, b: Bot | "admin", kind: string, data?: Record<string, unknown>) {
  const bot = b === "admin" ? w.admin : b;
  bot.saw.push({ at: Date.now(), who: bot.person.local, kind, ok: true, data });
}

// A broken rule or a wrong answer. The run goes on, and fails at the end.
export function problem(w: World, area: string, message: string, detail?: unknown) {
  const d = detail === undefined ? undefined : typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 600);
  w.problems.push({ at: Date.now(), area, message, detail: d });
  console.log(`  PROBLEM [${area}] ${message}${d ? `: ${d}` : ""}`);
}

export function check(w: World, step: string, name: string, ok: boolean, detail?: string) {
  w.checks.push({ step, name, ok, detail });
  if (!ok) console.log(`  FAIL ${step} ${name}${detail ? `: ${detail}` : ""}`);
}

// ---------------------------------------------------------------------------
// The run row and the clock
// ---------------------------------------------------------------------------

let pausedSince: number | null = null;
let pausedTotal = 0;

// Time that has passed while the run was not paused.
export const runTime = () => Date.now() - pausedTotal - (pausedSince ? Date.now() - pausedSince : 0);

// Many bots wait at once. They share one read of the run row, at most every 400 ms.
let lastRead: { at: number; p: Promise<void> } | null = null;
export async function refresh(w: World) {
  if (!lastRead || Date.now() - lastRead.at > 400) lastRead = { at: Date.now(), p: readRun(w).catch(() => {}) };
  await lastRead.p;
  if (gone) throw new Stopped();
  if (w.run.stop_requested) throw new Stopped();
  if (w.dayEpoch !== undefined && w.run.next_day_count !== w.dayEpoch) throw new DayOver();
}

// The run row as it is right now, for the day loop.
export async function readNow(w: World) {
  lastRead = { at: Date.now(), p: readRun(w).catch(() => {}) };
  await lastRead.p;
  if (gone || w.run.stop_requested) throw new Stopped();
}

// The run row was deleted: the run cannot go on. A read that fails keeps the last state.
let gone = false;
async function readRun(w: World) {
  const { data, error } = await w.svc.from("test_runs").select(RUN_COLUMNS).eq("id", w.run.id).maybeSingle();
  if (error) return;
  if (!data) {
    gone = true;
    return;
  }
  const was = w.run.paused;
  const before = w.run;
  w.run = data as RunRow;
  if (before.seat !== w.run.seat || before.empty_seat !== w.run.empty_seat) {
    w.seatLog.push({ seat: w.run.seat, empty: w.run.empty_seat, at: Date.now(), stage: w.stage });
    console.log(`   Seat: you now hold the ${w.run.seat} seat${w.run.empty_seat ? " (empty)" : ""}.`);
  }
  if (w.run.paused && !was) pausedSince = Date.now();
  if (!w.run.paused && was && pausedSince) {
    pausedTotal += Date.now() - pausedSince;
    pausedSince = null;
  }
}

let lastWrite = 0;
let pendingStatus: Record<string, unknown> = {};
let flushing: Promise<void> | null = null;

// Where the run is, for the control bar. Bot counts are written at most once a second.
export async function status(w: World, fields: Record<string, unknown>, force = true) {
  pendingStatus = { ...pendingStatus, ...fields };
  if (!force && Date.now() - lastWrite < 1_000) return;
  lastWrite = Date.now();
  const write = { ...pendingStatus, heartbeat_at: new Date().toISOString() };
  pendingStatus = {};
  flushing = (async () => {
    await w.svc.from("test_runs").update(write).eq("id", w.run.id);
  })();
  await flushing;
}

// Waits `ms` of run time: the clock stops while paused, and a stop ends the run.
export async function wait(w: World, ms: number) {
  const until = runTime() + ms;
  while (runTime() < until) {
    await new Promise((r) => setTimeout(r, Math.min(500, Math.max(10, until - runTime()))));
    await refresh(w);
  }
}

export async function waitUntil(w: World, at: number) {
  if (runTime() < at) await wait(w, at - runTime());
}

// While paused, nothing new starts.
export async function whilePaused(w: World) {
  await refresh(w);
  while (w.run.paused) {
    await new Promise((r) => setTimeout(r, 400));
    await refresh(w);
  }
}

// Step pace: nothing moves until Next is pressed.
export async function gate(w: World, what: string) {
  await whilePaused(w);
  if (w.run.pace !== "step") return;
  const start = w.run.next_count;
  await status(w, { waiting_for_next: true, happening: `Next: ${what}. Press Next to go on.` });
  while (w.run.next_count === start) {
    await new Promise((r) => setTimeout(r, 400));
    await refresh(w);
  }
  await status(w, { waiting_for_next: false });
}

export const holds = (w: World, seat: Seat) => w.run.seat === seat;

// Waits for the person in a seat to do their part, up to a deadline the bar shows.
// In step pace the deadline is the next press of Next. Next ends the wait in any pace: "go
// on without me". "left" means the person moved to another seat first, so its bot takes over.
export type PersonResult = "done" | "left" | "timeout";
export async function waitForPerson(w: World, seat: Seat, todo: string | (() => string), ms: number, done: () => Promise<boolean>): Promise<PersonResult> {
  if (!holds(w, seat)) return "left";
  const start = w.run.next_count;
  // No deadline (Infinity): the run waits as long as it takes. The admin seat, day by day.
  const until = runTime() + ms;
  const text = () => (typeof todo === "string" ? todo : todo());
  let shown = text();
  const show = () => status(w, { todo: (shown = text()), deadline: w.run.pace === "step" || !isFinite(ms) ? null : new Date(Date.now() + Math.max(0, until - runTime())).toISOString() });
  await show();
  let wasPaused = false;
  try {
    for (;;) {
      if (await done()) return "done";
      if (!holds(w, seat)) return "left";
      if (w.run.next_count !== start || (w.run.pace !== "step" && runTime() >= until)) return "timeout";
      await new Promise((r) => setTimeout(r, 1_000));
      await refresh(w);
      if (w.run.paused !== wasPaused) {
        wasPaused = w.run.paused;
        if (!wasPaused) await show();
      } else if (text() !== shown) await show();
    }
  } finally {
    await status(w, { todo: null, deadline: null });
  }
}

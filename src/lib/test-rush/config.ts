import { z } from "zod";

// Test rush: a whole rush played by bots on a test cycle, with one seat for a person.
// Shared by the runner (tools/test-rush), the server actions and the control bar.
// No server imports here.

export const SEATS = ["admin", "active", "rushee"] as const;
export type Seat = (typeof SEATS)[number];

export const PATHS = ["bid", "cut1", "cut2", "votes"] as const;
export type RusheePath = (typeof PATHS)[number];
export const PATH_LABEL: Record<RusheePath, string> = {
  bid: "Bid track: makes both cuts",
  cut1: "Cut at Cut 1",
  cut2: "Cut at Cut 2",
  votes: "Let the votes decide",
};

export const PACES = ["real", "fast", "step"] as const;
export type Pace = (typeof PACES)[number];
export const PACE_LABEL: Record<Pace, string> = {
  real: "Real time: events take their real length",
  fast: "Fast: each event takes a few minutes",
  step: "Step: nothing moves until you press Next",
};

// A whole rush at one pace, or one day at a time with a seat picked each day.
export const MODES = ["whole", "days"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_LABEL: Record<Mode, string> = {
  whole: "Whole rush: one seat, at a pace",
  days: "Day by day: pick a seat each day, then Run today and Next day",
};

export const DAY_PARTS = { cut: "Cut and release", before: "Before: check-in", during: "During: notes", after: "After: voting" } as const;
export type DayPart = keyof typeof DAY_PARTS;

export const SEAT_LABEL: Record<Seat, string> = { admin: "Admin", active: "Active", rushee: "Rushee" };

// The seat personas. The person in the run steps into these with the view switch.
export const SEAT_PERSONA: Record<Exclude<Seat, "admin">, string> = { active: "you-active", rushee: "you-rushee" };

export const RUN_DEFAULTS = { rushees: 200, actives: 78, seed: 2027, pace: "fast" as Pace, seat: "rushee" as Seat, path: "votes" as RusheePath };
export const RUN_LIMITS = { rushees: { min: 20, max: 300 }, actives: { min: 10, max: 79 } } as const;

export const runSchema = z.object({
  seat: z.enum(SEATS),
  path: z.enum(PATHS).default("votes"),
  pace: z.enum(PACES),
  seed: z.coerce.number().int().min(1).max(999_999),
  rushees: z.coerce.number().int().min(RUN_LIMITS.rushees.min).max(RUN_LIMITS.rushees.max),
  actives: z.coerce.number().int().min(RUN_LIMITS.actives.min).max(RUN_LIMITS.actives.max),
  emptySeat: z.boolean().default(false),
  mode: z.enum(MODES).default("whole"),
});
export type RunInput = z.infer<typeof runSchema>;

export const LIVE_STATUSES = ["requested", "starting", "running", "checking"] as const;

// What the control bar shows. Mirrors my_test_run().
export type RunStatus = {
  id: string;
  cycle_id: string | null;
  status: string;
  seat: Seat;
  path: RusheePath;
  pace: Pace;
  stage: string | null;
  step: string | null;
  happening: string | null;
  todo: string | null;
  deadline: string | null;
  bots_acted: number;
  bots_total: number;
  waiting_for_next: boolean;
  paused: boolean;
  result_summary: string | null;
  heartbeat_at: string | null;
  mode: Mode;
  // Day by day only.
  day_seat: Seat | null;
  day_state: "pick" | "ready" | "running" | "done" | "moving" | null;
  day_index: number;
  days_total: number;
  day_label: string | null;
  day_part: DayPart | null;
  cut_due: string | null;
};

export const DAY_COMMANDS = ["run_today", "next_day"] as const;

// Chrome the test tool adds to the page. Screen records leave it out.
export const TEST_CHROME_ATTR = "data-test-chrome";

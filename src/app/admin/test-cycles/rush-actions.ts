"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, isAdmin } from "@/lib/auth/viewer";
import { createClient } from "@/lib/supabase/server";
import type { RunStatus } from "@/lib/test-rush/config";
import { runSchema } from "@/lib/test-rush/config";
import { getMyRun, testRushEnabled } from "@/lib/test-rush/server";
import { savedAdminClient } from "@/lib/test-cycles/session";

// Test rush actions. Local Supabase only. Every write is a database function that refuses
// anyone but a real admin. From inside a persona, the admin's own saved session is used.

export type RushFormState = { error?: string; notice?: string };

const OFF = "The test rush only runs against Supabase on this computer.";

// The real admin, whether they are signed in as themselves or stepped into a persona.
async function asTester() {
  // Personas are never admins, so an admin here is signed in as themselves.
  if (isAdmin(await getViewer())) return createClient();
  return savedAdminClient();
}

export async function startTestRush(_prev: RushFormState, fd: FormData): Promise<RushFormState> {
  if (!testRushEnabled()) return { error: OFF };
  const raw = Object.fromEntries(fd);
  // Day by day: the seat is picked each day, so it starts unset (stored as admin).
  const parsed = runSchema.safeParse({ ...raw, seat: raw.mode === "days" ? "admin" : raw.seat, pace: raw.mode === "days" ? "fast" : raw.pace, emptySeat: fd.get("emptySeat") === "on" });
  if (!parsed.success) return { error: `Check ${String(parsed.error.issues[0].path[0])}: ${parsed.error.issues[0].message}` };
  const r = parsed.data;
  const client = await asTester();
  if (!client) return { error: "Only admins can do this." };
  const { error } = await client.rpc("request_test_run", {
    p_seat: r.seat,
    p_path: r.path,
    p_pace: r.pace,
    p_seed: r.seed,
    p_rushees: r.rushees,
    p_actives: r.actives,
    p_empty_seat: r.emptySeat,
    p_mode: r.mode,
  });
  if (error) return { error: /already running/i.test(error.message) ? "A test rush is already running. Stop it first." : /admin/i.test(error.message) ? "Only admins can do this." : "Could not start the run. Try again." };
  revalidatePath("/admin/test-cycles");
  return {
    notice: r.mode === "days"
      ? "Requested. The runner sets up the cycle and signs in the bots, about a minute. Then pick your seat for the first day with the view buttons."
      : "Requested. The runner sets up the cycle and signs in the bots, which takes about a minute.",
  };
}

const command = z.enum(["pause", "resume", "next", "stop", "run_today", "next_day"]);
export type RunCommand = z.infer<typeof command>;

// What the database said no to, in words for the bar. None of it is about rush data.
const REFUSALS: [RegExp, string][] = [
  [/finished/i, "This run has finished."],
  [/pick your seat/i, "Pick your seat for today first, with the Admin, Active or Rushee view button."],
  [/already running/i, "Today is already running."],
  [/next day to start|already moving/i, "Moving to the next day. Wait a moment."],
  [/last day/i, "Bid Interviews are the last day for now."],
  [/locked for today/i, "Your seat is locked for today. Press Next day to change it."],
];

export async function runCommand(runId: string, cmd: RunCommand): Promise<{ error?: string }> {
  if (!testRushEnabled()) return { error: OFF };
  const client = await asTester();
  if (!client) return { error: "Only the admin running this test can do this." };
  const { error } = await client.rpc("test_run_command", { p_run_id: z.string().uuid().parse(runId), p_command: command.parse(cmd) });
  if (error) return { error: REFUSALS.find(([re]) => re.test(error.message))?.[1] ?? "Could not send that. Try again." };
  revalidatePath("/admin/test-cycles");
  return {};
}

// For the control bar, which asks every few seconds.
export async function myRunStatus(): Promise<RunStatus | null> {
  if (!testRushEnabled()) return null;
  return getMyRun(await createClient());
}

// What the person in the run saw. The database works out the run and the view itself,
// and ignores anyone who is not in a live run.
export async function recordScreen(path: string, body: string): Promise<void> {
  if (!testRushEnabled()) return;
  const supabase = await createClient();
  await supabase.rpc("record_test_screen", { p_path: String(path).slice(0, 300), p_body: String(body).slice(0, 40_000) });
}

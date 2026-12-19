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
  const parsed = runSchema.safeParse({ ...Object.fromEntries(fd), emptySeat: fd.get("emptySeat") === "on" });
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
  });
  if (error) return { error: /already running/i.test(error.message) ? "A test rush is already running. Stop it first." : /admin/i.test(error.message) ? "Only admins can do this." : "Could not start the run. Try again." };
  revalidatePath("/admin/test-cycles");
  return { notice: "Requested. The runner sets up the cycle and signs in the bots, which takes about a minute." };
}

const command = z.enum(["pause", "resume", "next", "stop"]);

export async function runCommand(runId: string, cmd: "pause" | "resume" | "next" | "stop"): Promise<{ error?: string }> {
  if (!testRushEnabled()) return { error: OFF };
  const client = await asTester();
  if (!client) return { error: "Only the admin running this test can do this." };
  const { error } = await client.rpc("test_run_command", { p_run_id: z.string().uuid().parse(runId), p_command: command.parse(cmd) });
  if (error) return { error: /finished/i.test(error.message) ? "This run has finished." : "Could not send that. Try again." };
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

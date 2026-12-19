"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/viewer";
import type { Json } from "@/lib/database.types";
import { sendReleaseEmails } from "@/lib/email/release-emails";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { STAGES, TEST_VIEWS, VIEW_PERSONA, createSchema, type Stage, type TestView } from "@/lib/test-cycles/config";
import { SEAT_PERSONA } from "@/lib/test-rush/config";
import { populate, removeTestPhotos, setStage, simulateLive } from "@/lib/test-cycles/engine";
import { enterPersona, hasReturnSession, leavePersona, setTestModeCookie } from "@/lib/test-cycles/session";

// Every action first calls a database function as the signed in user. Those
// functions refuse anyone but a real admin and write the audit log. Only after
// that does the service role engine touch the test cycle.

export type FormState = { error?: string; notice?: string };

const uuid = z.string().uuid();
const PAGE = "/admin/test-cycles";

function friendly(message: string) {
  if (/admin access required|permission denied|row-level security/i.test(message)) return "Only admins can do this.";
  if (/duplicate key.*cycles_name/i.test(message)) return "A cycle with that name already exists.";
  if (/not a test cycle|not an active test cycle/i.test(message)) return "That test cycle no longer exists.";
  if (/only move forward/i.test(message)) return message;
  if (/no event is live/i.test(message)) return message;
  if (/locked for today/i.test(message)) return "Your seat is locked for today. Press Next day to change it.";
  if (/next day to start/i.test(message)) return "Moving to the next day. Wait a moment.";
  if (/could not find the function|does not exist|schema cache/i.test(message)) {
    return "The database is missing the test cycles update. Run supabase db push.";
  }
  return "Something went wrong. Try again.";
}

// To Mailpit on this computer. Anywhere else they are marked as skipped, never sent.
function emailAfter(cutIds: string[]) {
  after(async () => {
    for (const id of cutIds) await sendReleaseEmails(id).catch((e) => console.error("release emails", e));
  });
}

async function adminLog(cycleId: string, action: "populate" | "set_stage" | "simulate", details: { [key: string]: Json | undefined }) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("log_test_cycle_event", { p_cycle_id: cycleId, p_action: action, p_details: details });
  return error;
}

export async function createTestCycle(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = createSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue.path[0] === "name" ? issue.message : `Check ${String(issue.path[0])}: ${issue.message}` };
  }
  const input = parsed.data;

  const supabase = await createClient();
  const { data: cycle, error } = await supabase.rpc("create_test_cycle", {
    p_name: input.name,
    p_config: { rushees: input.rushees, actives: input.actives, seed: input.seed, stage: "registration", live_fill: 0.5 },
  });
  if (error || !cycle) return { error: friendly(error?.message ?? "") };

  try {
    const { released, ...result } = await populate(createAdminClient(), cycle.id, input);
    emailAfter(released);
    await adminLog(cycle.id, "populate", { ...result, stage: input.stage });
  } catch (e) {
    console.error("populate test cycle", e);
    revalidatePath(PAGE);
    return { error: "The cycle was created but filling it failed partway. Delete it and try again." };
  }
  revalidatePath(PAGE);
  redirect(`${PAGE}?id=${cycle.id}`);
}

export async function moveToStage(cycleId: string, stage: Stage): Promise<FormState> {
  await requireAdmin();
  const id = uuid.parse(cycleId);
  const to = z.enum(STAGES).parse(stage);
  const logError = await adminLog(id, "set_stage", { to });
  if (logError) return { error: friendly(logError.message) };
  try {
    const r = await setStage(createAdminClient(), id, to);
    revalidatePath(PAGE);
    emailAfter(r.released);
    const cut = r.cuts.map((c) => ` Cut ${c.cut}: ${c.advanced} move on, ${c.out} do not.`).join("");
    return { notice: `Added ${r.checkIns} check-ins and ${r.votes} vote rows.${cut}` };
  } catch (e) {
    console.error("set test stage", e);
    return { error: friendly(e instanceof Error ? e.message : "") };
  }
}

export async function simulateActivity(cycleId: string): Promise<FormState> {
  await requireAdmin();
  const id = uuid.parse(cycleId);
  const logError = await adminLog(id, "simulate", {});
  if (logError) return { error: friendly(logError.message) };
  try {
    const r = await simulateLive(createAdminClient(), id);
    revalidatePath(PAGE);
    return { notice: `Added ${r.checkIns} check-ins and ${r.votes} vote rows. The night is ${Math.round(r.fill * 100)}% done.` };
  } catch (e) {
    return { error: friendly(e instanceof Error ? e.message : "") };
  }
}

export async function deleteTestCycle(cycleId: string): Promise<FormState> {
  await requireAdmin();
  const id = uuid.parse(cycleId);
  try {
    await removeTestPhotos(createAdminClient(), id);
  } catch (e) {
    return { error: friendly(e instanceof Error ? e.message : "") };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_test_cycle", { p_cycle_id: id });
  if (error) return { error: friendly(error.message) };
  const { data: ctx } = await supabase.rpc("my_test_context");
  await setTestModeCookie(Boolean(ctx?.length));
  revalidatePath(PAGE);
  redirect(PAGE);
}

// The Admin, Active and Rushee buttons. Works from your own account or from inside a
// persona: it first returns to the admin session, then opens the requested view.
export async function switchTestView(cycleId: string, view: TestView): Promise<FormState> {
  const id = uuid.parse(cycleId);
  const to = z.enum(TEST_VIEWS).parse(view);

  // Day by day: the seat is locked for the day. Say so before leaving the persona, so a
  // refused switch keeps you where you are. The database refuses it too.
  const { data: mine } = await (await createClient()).rpc("my_test_run");
  const myRun = mine?.[0];
  if (myRun?.cycle_id === id && myRun.mode === "days" && ["starting", "running"].includes(myRun.status)) {
    if (myRun.day_state === "moving") return { error: "Moving to the next day. Wait a moment." };
    if (myRun.day_seat && myRun.day_seat !== to) return { error: "Your seat is locked for today. Press Next day to change it." };
  }

  const wasPersona = await hasReturnSession();
  if (wasPersona && !(await leavePersona())) redirect("/login");

  // Now acting as the admin again. The database functions below refuse anyone else.
  const fail = (error: string): FormState => {
    // The persona session is already gone, so this page no longer matches who you are.
    if (wasPersona) redirect(`${PAGE}?id=${id}`);
    return { error };
  };
  const supabase = await createClient();

  // During a test rush the view is your seat. Switching it hands the seat you leave back
  // to its bot, and the run carries on.
  // A run's cycle keeps its seat personas after the run ends, so you can still look around.
  const { data: run } = await supabase.from("test_runs").select("id, status").eq("cycle_id", id).maybeSingle();
  if (run && (run.status === "starting" || run.status === "running")) {
    const { error } = await supabase.rpc("test_run_command", { p_run_id: run.id, p_command: "seat", p_seat: to });
    if (error) return fail(friendly(error.message));
  }

  if (to === "admin") {
    const { error } = await supabase.rpc("set_test_focus", { p_cycle_id: id });
    if (error) return fail(friendly(error.message));
    await setTestModeCookie(true);
    revalidatePath("/", "layout");
    redirect("/home");
  }

  const { data: persona } = await supabase
    .from("test_personas")
    .select("user_id")
    .eq("cycle_id", id)
    .eq("persona_key", run ? SEAT_PERSONA[to] : VIEW_PERSONA[to])
    .maybeSingle();
  if (!persona?.user_id) return fail("This test cycle has no account for that view.");
  const error = await enterPersona(persona.user_id);
  if (error) return fail(error);
  revalidatePath("/", "layout");
  redirect("/");
}

export async function viewAsPersona(personaUserId: string): Promise<FormState> {
  await requireAdmin();
  const error = await enterPersona(uuid.parse(personaUserId));
  if (error) return { error };
  redirect("/");
}

// From the test banner: back to your own account and the real cycle.
export async function exitTesting() {
  const { data: ctx } = await (await createClient()).rpc("my_test_context");
  const cycleId = ctx?.[0]?.cycle_id;
  if ((await hasReturnSession()) && !(await leavePersona())) redirect("/login");
  const supabase = await createClient();
  await supabase.rpc("set_test_focus", { p_cycle_id: null as unknown as string });
  await setTestModeCookie(false);
  revalidatePath("/", "layout");
  redirect(cycleId ? `${PAGE}?id=${cycleId}` : PAGE);
}

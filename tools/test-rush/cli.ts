// pnpm test-rush                       serve the app and wait for runs started on the Testing screen
// pnpm test-rush --seat rushee ...     serve the app and start one run now
//
// pnpm test-rush --days ...            start a day by day run now: pick a seat each day
//
// Options: --seat admin|active|rushee  --path bid|cut1|cut2|votes  --pace real|fast|step
//          --seed N  --rushees N  --actives N  --empty-seat  --port 3120  --no-build
//          --reuse-app  --quick (shorter fast windows, for trying the tool itself)
//
// Local Supabase and Mailpit only. Anything else is refused before a single request.
import { spawn } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { RUN_DEFAULTS, runSchema, type Pace, type RusheePath, type Seat } from "@/lib/test-rush/config";
import * as phone from "./bots/browser";
import { runChecks } from "./checks";
import { Actions, Session } from "./client";
import { conduct } from "./conductor";
import { playDays } from "./days";
import { assertLocal, localStack, type Local } from "./env";
import { Mailpit } from "./mailpit";
import { Metrics } from "./metrics";
import { writeReport } from "./report";
import { build, serve } from "./server";
import { createCycle, ensureAdminBot, makeBots, signInAdminBot } from "./setup";
import { Stopped, status, timingFor, type RunRow, type Service, type World } from "./world";

const root = process.cwd();
const { values: args } = parseArgs({
  options: {
    seat: { type: "string" },
    path: { type: "string" },
    pace: { type: "string" },
    seed: { type: "string" },
    rushees: { type: "string" },
    actives: { type: "string" },
    "empty-seat": { type: "boolean", default: false },
    port: { type: "string", default: "3120" },
    "no-build": { type: "boolean", default: false },
    "reuse-app": { type: "boolean", default: false },
    quick: { type: "boolean", default: false },
    days: { type: "boolean", default: false },
    run: { type: "string" },
    "app-url": { type: "string" },
    label: { type: "string" },
  },
});

function service(local: Local): Service {
  assertLocal(local.api, "Supabase");
  return createClient<Database>(local.api, local.secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

// A run the runner died in the middle of is marked, so a new one can start.
async function clearStale(svc: Service) {
  const { data } = await svc.from("test_runs").select("id, heartbeat_at, created_at").in("status", ["requested", "starting", "running", "checking"]);
  for (const r of data ?? []) {
    const last = new Date(r.heartbeat_at ?? r.created_at).getTime();
    if (Date.now() - last > 20_000) await svc.from("test_runs").update({ status: "error", result_summary: "The runner stopped answering.", finished_at: new Date().toISOString() }).eq("id", r.id);
  }
}

// ---------------------------------------------------------------------------
// One run, in its own process
// ---------------------------------------------------------------------------

async function runOne(runId: string, appUrl: string) {
  const local = localStack();
  assertLocal(appUrl, "the app");
  const svc = service(local);
  const started = Date.now();
  const { data: row, error } = await svc.from("test_runs").select("*").eq("id", runId).single();
  if (error || !row) throw new Error(`No run ${runId}`);
  const metrics = new Metrics();
  const actions = new Actions(root);
  const mail = new Mailpit(local.mailpit);
  const newSession = (label: string) => new Session(local, appUrl, actions, metrics, label);
  const timing = timingFor(row.pace as Pace, args.quick);
  const w = {
    run: row as unknown as RunRow,
    seed: row.seed,
    sizes: { rushees: row.rushees, actives: row.actives },
    local,
    appUrl,
    root,
    svc,
    mail,
    metrics,
    actions,
    timing,
    checks: [],
    problems: [],
    stageLog: [],
    doorCode: new Map(),
    acted: new Set<string>(),
    stage: "setup",
    seatLog: [{ seat: row.seat, empty: row.empty_seat, at: Date.now(), stage: "setup" }],
    bots: [],
    newSession,
    played: new Set<number>(),
  } as unknown as World;
  const days = row.mode === "days";

  let outcome: "passed" | "failed" | "stopped" | "error" = "error";
  let message: string | undefined;
  try {
    await status(w, { status: "starting", happening: "Signing in the admin bot and making the cycle", heartbeat_at: new Date().toISOString() });
    const adminId = await ensureAdminBot(svc);
    w.admin = await signInAdminBot(w, adminId);
    const made = await createCycle(w);
    Object.assign(w, made);
    await status(w, { happening: `Signing in ${row.rushees + row.actives + 3} bots with their own email codes` });
    w.bots = await makeBots(w);
    await status(w, { status: "running", bots_total: w.bots.length });
    if (w.bots.some((b) => b.person.browser)) await phone.launch();
    if (days) await playDays(w, Boolean(args.quick));
    else await conduct(w);
    await status(w, { status: "checking", stage: "checks", happening: "Comparing what every seat recorded with the database", todo: null, deadline: null });
    await runChecks(w);
    outcome = w.problems.length || w.checks.some((c) => !c.ok) ? "failed" : "passed";
  } catch (e) {
    if (e instanceof Stopped && days && w.bots.length) {
      // Day by day, Finish ends the run: every record is compared with the database.
      await status(w, { status: "checking", day_part: null, happening: "Comparing what every seat recorded with the database", todo: null, deadline: null }).catch(() => {});
      await runChecks(w).catch((x) => {
        message = x instanceof Error ? x.message : String(x);
        console.error("checks:", x);
      });
      outcome = message ? "error" : w.problems.length || w.checks.some((c) => !c.ok) ? "failed" : "passed";
    } else if (e instanceof Stopped) outcome = "stopped";
    else {
      outcome = "error";
      message = e instanceof Error ? e.message : String(e);
      console.error(e);
    }
    if (w.cycleId && outcome === "error") await runChecks(w).catch((x) => console.error("checks:", x));
  } finally {
    await phone.close();
  }
  const failed = w.checks.filter((c) => !c.ok).length;
  const summary =
    outcome === "passed" ? `Passed: ${w.checks.length} checks, no problems. Report in docs/test-rush-report.md.`
    : outcome === "failed" ? `Failed: ${failed} of ${w.checks.length} checks, ${w.problems.length} problems. Report in docs/test-rush-report.md.`
    : outcome === "stopped" ? "Stopped." : `Runner error: ${message?.slice(0, 200)}`;
  const report = w.cycleId ? writeReport(w, { started, outcome, error: message, label: args.label }) : null;
  await svc.from("test_runs").update({ status: outcome, result_summary: summary, finished_at: new Date().toISOString(), todo: null, deadline: null, waiting_for_next: false, happening: summary }).eq("id", runId);
  console.log(`\n${summary}${report ? `\nCopy: ${path.relative(root, report.copy)}` : ""}`);
  return outcome;
}

// ---------------------------------------------------------------------------
// The runner: serves the app, keeps the heartbeat, starts each requested run
// ---------------------------------------------------------------------------

let current: ReturnType<typeof spawn> | null = null;
function child(runId: string, appUrl: string): Promise<number> {
  const extra = [args.quick ? "--quick" : "", args.label ? `--label=${args.label}` : ""].filter(Boolean);
  const p = spawn(process.execPath, [...process.execArgv, path.join(root, "tools/test-rush/cli.ts"), "--run", runId, "--app-url", appUrl, ...extra], { cwd: root, stdio: "inherit" });
  current = p;
  return new Promise((resolve) => p.on("exit", (code) => {
    current = null;
    resolve(code ?? 1);
  }));
}

async function main() {
  if (args.run) {
    // A stray rejection in one bot must not take the whole run down.
    process.on("unhandledRejection", (e) => console.error("  unhandled:", e instanceof Error ? e.message : e));
    // If the runner that started this run goes away, so does the run.
    const parent = process.ppid;
    setInterval(() => {
      if (process.ppid !== parent) process.exit(1);
    }, 2_000).unref();
    const outcome = await runOne(args.run, args["app-url"]!);
    process.exit(outcome === "passed" ? 0 : outcome === "stopped" ? 0 : 1);
  }
  const local = localStack();
  const svc = service(local);
  const port = Number(args.port);
  const appUrl = `http://localhost:${port}`;
  const oneRun = Boolean(args.seat) || args.days;
  let input: ReturnType<typeof runSchema.parse> | null = null;
  if (oneRun) {
    input = runSchema.parse({
      seat: (args.seat ?? "admin") as Seat,
      path: (args.path ?? RUN_DEFAULTS.path) as RusheePath,
      pace: (args.pace ?? RUN_DEFAULTS.pace) as Pace,
      seed: args.seed ?? RUN_DEFAULTS.seed,
      rushees: args.rushees ?? RUN_DEFAULTS.rushees,
      actives: args.actives ?? RUN_DEFAULTS.actives,
      emptySeat: args["empty-seat"],
      mode: args.days ? "days" : "whole",
    });
  }
  console.log(`Local Supabase ${local.api}, Mailpit ${local.mailpit}.`);
  const reuse = args["reuse-app"];
  if (!args["no-build"] && !reuse) build(root, local, appUrl);
  const { child: app } = await serve(root, local, port, { reuse });
  console.log(`App: ${appUrl}`);
  const beat = async () => void (await svc.rpc("test_rush_heartbeat", { p_app_url: appUrl }));
  await beat();
  const heart = setInterval(() => void beat().catch(() => {}), 5_000);
  const stop = () => {
    clearInterval(heart);
    current?.kill();
    app?.kill();
  };
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(sig, () => {
      stop();
      process.exit(130);
    });
  }
  await clearStale(svc);

  let code = 0;
  try {
    if (input) {
      const { data, error } = await svc
        .from("test_runs")
        .insert({
          seat: input.seat, path: input.path, pace: input.mode === "days" ? "fast" : input.pace, seed: input.seed, rushees: input.rushees, actives: input.actives,
          empty_seat: input.mode === "days" ? false : input.emptySeat, happening: "Starting", mode: input.mode, day_state: input.mode === "days" ? "pick" : null,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message.includes("one_live") || error.code === "23505" ? "A test rush is already running. Stop it on the Testing screen first." : error.message);
      if (input.mode === "days") {
        console.log(`Run ${data.id.slice(0, 8)}: day by day, path ${input.path}. Sign in at ${appUrl}, open Testing, pick your seat with the view switch, then press Run today.`);
      } else {
        console.log(`Run ${data.id.slice(0, 8)}: seat ${input.seat}${input.emptySeat ? " (empty)" : ""}, path ${input.path}, pace ${input.pace}.`);
        if (!input.emptySeat) console.log(`Sign in at ${appUrl}, open Testing, and use the view switch to take your seat.`);
      }
      code = await child(data.id, appUrl);
    } else {
      console.log(`Listening. Start a run on the Testing screen at ${appUrl}/admin/test-cycles. Ctrl+C to stop.`);
      for (;;) {
        const { data } = await svc.from("test_runs").select("id").eq("status", "requested").order("created_at").limit(1).maybeSingle();
        if (data) {
          await svc.from("test_runs").update({ status: "starting", heartbeat_at: new Date().toISOString() }).eq("id", data.id);
          await child(data.id, appUrl);
        }
        await new Promise((r) => setTimeout(r, 2_000));
      }
    }
  } finally {
    stop();
  }
  process.exit(code);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

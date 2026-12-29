// The app under test: a production build, served on this computer, wired to local
// Supabase and Mailpit only. Email can never leave for Resend from here.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Local } from "./env";

export function appEnv(local: Local, appUrl: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: local.api,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.publishable,
    SUPABASE_SECRET_KEY: local.secret,
    MAILPIT_URL: local.mailpit,
    APP_URL: appUrl,
    RESEND_API_KEY: "",
    BOOTSTRAP_ADMIN_EMAIL: "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

async function answering(url: string) {
  try {
    await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2_000) });
    return true;
  } catch {
    return false;
  }
}

export function build(root: string, local: Local, appUrl: string) {
  console.log("Building the app for production (local Supabase keys only)...");
  const t = Date.now();
  const r = spawnSync("pnpm", ["exec", "next", "build"], { cwd: root, env: appEnv(local, appUrl), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  mkdirSync(path.join(root, ".test-rush"), { recursive: true });
  writeFileSync(path.join(root, ".test-rush/build.log"), `${r.stdout}\n${r.stderr}`);
  if (r.status !== 0) {
    console.error(`${r.stdout}\n${r.stderr}`.split("\n").slice(-40).join("\n"));
    throw new Error("The production build failed. See .test-rush/build.log");
  }
  console.log(`Built in ${Math.round((Date.now() - t) / 1000)} s.`);
}

export async function serve(root: string, local: Local, port: number, { reuse = false } = {}): Promise<{ url: string; child: ChildProcess | null }> {
  const url = `http://localhost:${port}`;
  if (await answering(url)) {
    if (reuse) return { url, child: null };
    throw new Error(`Something is already serving ${url}. Stop it, pick another port with --port, or pass --reuse-app if it is this app's production build on local Supabase.`);
  }
  const child = spawn(path.join(root, "node_modules/.bin/next"), ["start", "-p", String(port)], { cwd: root, env: appEnv(local, url), stdio: ["ignore", "pipe", "pipe"] });
  const log: string[] = [];
  child.stdout?.on("data", (d) => log.push(String(d)));
  child.stderr?.on("data", (d) => log.push(String(d)));
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`The app stopped while starting:\n${log.join("").slice(-2000)}`);
    if (await answering(url)) return { url, child };
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error("The app did not start within a minute");
}

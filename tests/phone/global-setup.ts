import { spawn, spawnSync } from "node:child_process";
import localSupabase from "../global-setup";

const PORT = 3110; // pnpm dev:local uses 3100

// Builds the app with local keys and serves it on its own port, so it never touches a
// dev server that is already running, or the hosted project.
// PHONE_TEST_URL uses an app that is already up. It must be local too.
export default async function setup() {
  localSupabase(); // refuses anything but local Supabase, and sets the local keys
  const given = process.env.PHONE_TEST_URL;
  if (given) {
    if (!["127.0.0.1", "localhost"].includes(new URL(given).hostname)) throw new Error(`Refusing to test ${given}`);
    return;
  }
  const url = `http://localhost:${PORT}`;
  if (await fetch(url).then(() => true, () => false)) throw new Error(`Port ${PORT} is in use. Stop what is running there first.`);

  const next = "node_modules/.bin/next";
  const build = spawnSync(next, ["build"], { encoding: "utf8" });
  if (build.status !== 0) throw new Error(`next build failed\n${build.stdout}\n${build.stderr}`);
  const server = spawn(next, ["start", "-p", String(PORT)], { stdio: "ignore" });
  for (let i = 0; ; i++) {
    if (await fetch(`${url}/login`).then((r) => r.ok, () => false)) break;
    if (i > 120) {
      server.kill();
      throw new Error("The app did not start");
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  process.env.PHONE_TEST_URL = url;
  return () => void server.kill();
}

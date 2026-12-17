import { execSync } from "node:child_process";

// Reads URLs and keys from the local Supabase stack and refuses to run anywhere else.
// RLS tests create throwaway users, so they must never touch the hosted project.
export default function setup() {
  let status: Record<string, string>;
  try {
    status = JSON.parse(execSync("supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
  } catch {
    throw new Error("Local Supabase is not running. Start it with: supabase start");
  }
  const apiUrl = new URL(status.API_URL);
  if (!["127.0.0.1", "localhost"].includes(apiUrl.hostname)) {
    throw new Error(`Refusing to run tests against ${status.API_URL}`);
  }
  process.env.TEST_SUPABASE_URL = status.API_URL;
  process.env.TEST_PUBLISHABLE_KEY = status.PUBLISHABLE_KEY;
  process.env.TEST_SECRET_KEY = status.SECRET_KEY;
  // The app's own server modules read these. Local values only, checked above.
  process.env.NEXT_PUBLIC_SUPABASE_URL = status.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = status.PUBLISHABLE_KEY;
  process.env.SUPABASE_SECRET_KEY = status.SECRET_KEY;
  process.env.TEST_DB_URL = status.DB_URL;
  process.env.TEST_MAILPIT_URL = status.MAILPIT_URL;
  process.env.MAILPIT_URL = status.MAILPIT_URL;
  process.env.APP_URL = "http://localhost:3110";
  process.env.RESEND_API_KEY = "";
}

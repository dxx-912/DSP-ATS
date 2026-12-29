// Where the test rush runs. Local Supabase, local Mailpit and a local app only: anything
// else is refused before a single request is sent.
import { execSync } from "node:child_process";

export type Local = { api: string; publishable: string; secret: string; dbUrl: string; mailpit: string };

const LOCAL = ["127.0.0.1", "localhost", "::1", "[::1]"];
export const isLocalUrl = (url: string) => URL.canParse(url) && LOCAL.includes(new URL(url).hostname);

export function assertLocal(url: string, what: string) {
  if (!isLocalUrl(url)) throw new Error(`Refusing ${what} at ${url}. The test rush runs on this computer only.`);
}

export function localStack(): Local {
  let status: Record<string, string>;
  try {
    status = JSON.parse(execSync("supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
  } catch {
    throw new Error("Local Supabase is not running. Start it with: supabase start");
  }
  const local: Local = {
    api: status.API_URL,
    publishable: status.PUBLISHABLE_KEY,
    secret: status.SECRET_KEY,
    dbUrl: status.DB_URL,
    mailpit: status.MAILPIT_URL ?? status.INBUCKET_URL,
  };
  assertLocal(local.api, "Supabase");
  assertLocal(local.dbUrl.replace(/^postgres(ql)?:/, "http:"), "the database");
  assertLocal(local.mailpit, "Mailpit");
  return local;
}

// Every request a bot makes goes through here.
export function guardFetch(url: string) {
  assertLocal(url, "a request");
}

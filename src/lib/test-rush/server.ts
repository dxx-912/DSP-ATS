import "server-only";
import { SUPABASE_URL } from "@/lib/env";
import type { createClient } from "@/lib/supabase/server";
import type { RunStatus } from "./config";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// The test rush runs only against Supabase on this computer. Everything about it is off
// anywhere else, including the control bar and the Testing screen form.
export function testRushEnabled() {
  const host = new URL(SUPABASE_URL).hostname;
  return host === "127.0.0.1" || host === "localhost";
}

// The run the signed in person is part of: the seat persona, or an admin in admin view of
// the run's cycle. Null for everyone else, bots included.
export async function getMyRun(supabase: Supabase): Promise<RunStatus | null> {
  if (!testRushEnabled()) return null;
  const { data } = await supabase.rpc("my_test_run");
  return (data?.[0] as RunStatus | undefined) ?? null;
}

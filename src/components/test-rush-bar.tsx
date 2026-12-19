import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getMyRun, testRushEnabled } from "@/lib/test-rush/server";
import { TEST_MODE_COOKIE } from "@/lib/test-cycles/session";
import { TestRushBarClient } from "./test-rush-bar-client";

// The test rush control bar, on every screen, for the person in the run. Bots and
// everyone else get nothing, and nobody without the test cookie triggers a query.
export async function TestRushBar() {
  if (!testRushEnabled() || !(await cookies()).get(TEST_MODE_COOKIE)) return null;
  const run = await getMyRun(await createClient());
  if (!run) return null;
  return <TestRushBarClient initial={run} />;
}

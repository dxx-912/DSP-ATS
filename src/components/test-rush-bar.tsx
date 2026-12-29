import { createClient } from "@/lib/supabase/server";
import { getMyRun, testRushEnabled } from "@/lib/test-rush/server";
import { getTestContext } from "@/lib/test-cycles/context";
import { TestRushBarClient } from "./test-rush-bar-client";

// The test rush control bar, on every screen, for the person in the run. Bots and
// everyone else get nothing, and nobody outside a test cycle triggers a query.
export async function TestRushBar() {
  if (!testRushEnabled() || !(await getTestContext())) return null;
  const run = await getMyRun(await createClient());
  if (!run) return null;
  return <TestRushBarClient initial={run} />;
}

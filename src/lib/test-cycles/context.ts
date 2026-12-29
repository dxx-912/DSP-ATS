import "server-only";
import { cache } from "react";
import { getViewer, isAdmin } from "@/lib/auth/viewer";
import { createClient } from "@/lib/supabase/server";

// Only admins and test personas can be in a test cycle. Nobody else triggers the query.
export const canTest = cache(async () => {
  const viewer = await getViewer();
  return isAdmin(viewer) || Boolean(viewer?.profile?.is_test);
});

// The test cycle the signed in person is in: as a persona, or as an admin in admin view.
// The database is the only source, so every browser and address shows the same thing.
export const getTestContext = cache(async () => {
  if (!(await canTest())) return null;
  const { data } = await (await createClient()).rpc("my_test_context");
  return data?.[0] ?? null;
});

export type TestContext = NonNullable<Awaited<ReturnType<typeof getTestContext>>>;

export const testModeKey = (ctx: TestContext | null) => (ctx ? `${ctx.mode}:${ctx.cycle_id}` : null);

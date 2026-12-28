import { getTestContext, testModeKey } from "@/lib/test-cycles/context";

// Which test cycle the signed in person is in right now, if any. An open tab asks this to
// notice that testing started or ended somewhere else. Only ever about the caller.
export async function GET() {
  return Response.json({ mode: testModeKey(await getTestContext()) }, { headers: { "Cache-Control": "no-store" } });
}

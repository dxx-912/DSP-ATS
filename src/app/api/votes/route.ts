import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { SaveReply } from "@/lib/votes/ballot";

// Saves the signed in active's ballot for one round. A route and not a server action,
// because the phone needs its own timeout and must be able to send the same save again.
// Everything is decided by cast_votes() in the database.

const body = z.object({
  eventId: z.string().uuid(),
  voter: z.string().uuid(),
  votes: z.array(z.object({ rushee_id: z.string().uuid(), count: z.number().int().min(1).max(20) })).max(20),
  revision: z.number().int().min(0),
  saveId: z.string().uuid(),
});

const reply = (r: SaveReply, status = 200) => Response.json(r, { status, headers: { "Cache-Control": "no-store" } });
const refused = (message: string, status: number) => reply({ status: "refused", message }, status);

export async function POST(request: Request) {
  // A JSON body cannot be sent from another site without its permission check failing.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return refused("Could not read your votes.", 415);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refused("Could not read your votes. Reload the page.", 400);
  const b = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cast_votes", {
    p_event_id: b.eventId,
    p_voter: b.voter,
    p_votes: b.votes,
    p_revision: b.revision,
    p_save_id: b.saveId,
  });
  if (error) {
    if (/over the vote budget/i.test(error.message)) return refused("That is more votes than you have this round.", 409);
    if (/not checked in/i.test(error.message)) return refused("Someone you picked can no longer receive votes. Reload the page.", 409);
    if (/signed in as someone else|approved actives|permission denied|jwt/i.test(error.message)) return refused("You are signed out. Sign in again to vote.", 401);
    if (/no voting|invalid votes/i.test(error.message)) return refused("This round is not taking votes. Reload the page.", 409);
    // Unknown: say nothing about whether it was saved. The phone sends it again.
    console.error("cast_votes", error.code, error.message);
    return Response.json({ error: "Try again" }, { status: 503 });
  }
  const r = data as { status: "saved" | "stale" | "closed"; revision: number; save_id: string | null; votes: Record<string, number> };
  return reply({ status: r.status, revision: r.revision, saveId: r.save_id, votes: r.votes });
}

import { z } from "zod";
import { refusal, type SaveReply } from "@/lib/applications/config";
import { createClient } from "@/lib/supabase/server";

// Saves a draft. A route and not a server action, because the phone needs its own timeout
// and must be able to send while the page is closing. The database decides everything.

const body = z.object({ rusheeId: z.string().uuid(), answers: z.record(z.string().uuid(), z.string().max(10_000)) });

const reply = (r: SaveReply, status = 200) => Response.json(r, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  // A JSON body cannot be sent from another site without its permission check failing.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ status: "refused", message: "Could not read your answers." }, 415);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ status: "refused", message: "Could not read your answers. Reload the page." }, 400);

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_application", { p_rushee_id: parsed.data.rusheeId, p_answers: parsed.data.answers });
  if (!error) return reply({ status: "saved" });
  const message = refusal(error.message);
  if (message) return reply({ status: "refused", message }, 409);
  console.error("save_application", error.code, error.message);
  return Response.json({ error: "Try again" }, { status: 503 });
}

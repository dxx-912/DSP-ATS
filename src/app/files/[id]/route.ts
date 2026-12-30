import { z } from "zod";
import { fileLink } from "@/lib/data/application-files";
import { createClient } from "@/lib/supabase/server";

// Opens a resume or a transcript. The page only holds this address, so the role is
// checked, and a transcript view logged, each time a file is opened. Link to it with a
// plain <a>: Next's Link could load it before anyone taps.
export async function GET(_request: Request, { params }: RouteContext<"/files/[id]">) {
  const { id } = await params;
  const url = z.string().uuid().safeParse(id).success ? await fileLink(await createClient(), id) : null;
  if (!url) return new Response("File not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(null, { status: 303, headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

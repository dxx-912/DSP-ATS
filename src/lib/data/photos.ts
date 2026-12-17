import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

// The only code that touches the photos bucket. The bucket has no storage policies, so
// no signed in user can read it, upload to it or make a link, whatever their role.
// The database decides first, as the viewer. Only then does the server use its own key.

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const SIGNED_URL_SECONDS = 600;

const bucket = () => createAdminClient().storage.from("photos");

// Links that last 10 minutes, for the photos readable_photos() says the viewer may see.
// Paths they may not see are simply missing from the result.
export async function signPhotos(supabase: Supabase, paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data: allowed } = await supabase.rpc("readable_photos", { p_paths: unique });
  if (!allowed?.length) return out;
  const { data } = await bucket().createSignedUrls(allowed, SIGNED_URL_SECONDS);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

// Callers must build the path from the signed in rushee's own row, never from user input.
export async function uploadPhoto(path: string, file: File) {
  const { error } = await bucket().upload(path, file, { contentType: file.type });
  return !error;
}

export async function removePhoto(path: string) {
  await bucket().remove([path]);
}

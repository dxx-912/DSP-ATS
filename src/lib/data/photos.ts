import "server-only";
import { photoFiles, putPhoto, smallPath } from "@/lib/photo-files";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

// The only code that touches the photos bucket. The bucket has no storage policies, so
// no signed in user can read it, upload to it or make a link, whatever their role.
// The database decides first, as the viewer. Only then does the server use its own key.

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Paths = (string | null | undefined)[];

export const SIGNED_URL_SECONDS = 600;

const bucket = () => createAdminClient().storage.from("photos");

async function readable(supabase: Supabase, paths: Paths) {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  if (unique.length === 0) return [];
  const { data } = await supabase.rpc("readable_photos", { p_paths: unique });
  return data ?? [];
}

async function sign(paths: string[]) {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const { data } = await bucket().createSignedUrls(paths, SIGNED_URL_SECONDS);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

// Links that last 10 minutes, for the photos readable_photos() says the viewer may see.
// Paths they may not see are simply missing from the result.
export async function signPhotos(supabase: Supabase, paths: Paths) {
  return sign(await readable(supabase, paths));
}

// The small copy of each photo, keyed by the photo's own path. Use this in every list.
// Photos from before small copies existed fall back to the full file.
export async function signSmallPhotos(supabase: Supabase, paths: Paths) {
  const allowed = await readable(supabase, paths);
  const small = await sign(allowed.map(smallPath));
  const full = await sign(allowed.filter((p) => !small.has(smallPath(p))));
  return new Map(allowed.flatMap((p) => {
    const url = small.get(smallPath(p)) ?? full.get(p);
    return url ? [[p, url] as const] : [];
  }));
}

// Saves the photo and its small copy. Returns what to tell the person if it fails.
// Callers must build the path from the signed in rushee's own row, never from user input.
export async function savePhoto(path: string, file: File): Promise<string | null> {
  if (file.size > 5 * 1024 * 1024) return "Photo must be under 5 MB";
  let files;
  try {
    files = await photoFiles(Buffer.from(await file.arrayBuffer()));
  } catch {
    return "Use a JPG, PNG or WebP photo";
  }
  if (await putPhoto(createAdminClient().storage, path, files)) {
    await removePhoto(path);
    return "Photo upload failed. Try again.";
  }
  return null;
}

export async function removePhoto(path: string) {
  await bucket().remove([path, smallPath(path)]);
}

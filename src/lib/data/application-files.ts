import "server-only";
import { randomUUID } from "node:crypto";
import { MAX_FILE_BYTES, type FileKind } from "@/lib/applications/config";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

// The only code that touches the resumes and transcripts buckets. Like photos, they have
// no storage policies: nobody can read, link or upload with their own session. The
// database decides first, as the viewer. Only then does the server use its own key.

type Supabase = Awaited<ReturnType<typeof createClient>>;

const LINK_SECONDS = 120;
const bucket = (kind: FileKind) => createAdminClient().storage.from(`${kind}s`);

// A link this phone can upload one file to, straight to storage: PDFs can be larger than
// the host lets a request to the app be. It cannot replace a file that is already there.
// cycleId and rusheeId must come from the signed in rushee's own row.
export async function uploadLink(cycleId: string, rusheeId: string, kind: FileKind) {
  const path = `${cycleId}/${rusheeId}/${kind}-${randomUUID()}.pdf`;
  const { data } = await bucket(kind).createSignedUploadUrl(path);
  return data ? { path, url: data.signedUrl } : null;
}

export const ownPath = (cycleId: string, rusheeId: string, kind: FileKind, path: string) =>
  path.startsWith(`${cycleId}/${rusheeId}/${kind}-`) && /^[a-z0-9/-]+\.pdf$/.test(path);

// Checks what was uploaded and puts it on the application. Returns the database's message
// or what is wrong with the file, or null. The file is removed if it is not used.
export async function attachFile(rusheeId: string, kind: FileKind, path: string, name: string): Promise<string | null> {
  const files = bucket(kind);
  const { data: blob } = await files.download(path);
  if (!blob) return "upload missing";
  const isPdf = Buffer.from(await blob.slice(0, 1024).arrayBuffer()).includes("%PDF-");
  const problem = !isPdf
    ? "not a pdf"
    : blob.size > MAX_FILE_BYTES
      ? "too big"
      : (await createAdminClient().rpc("attach_application_file", { p_rushee_id: rusheeId, p_kind: kind, p_path: path, p_name: name, p_size: blob.size })).error?.message ?? null;
  if (problem) {
    await files.remove([path]);
    return problem;
  }
  // Earlier versions, and uploads that were never finished.
  const folder = path.slice(0, path.lastIndexOf("/"));
  const { data: all } = await files.list(folder);
  const old = (all ?? []).map((f) => `${folder}/${f.name}`).filter((p) => p !== path);
  if (old.length) await files.remove(old);
  return null;
}

// A link that lasts 2 minutes, or null if this viewer may not open the file. The database
// logs it when an admin opens a transcript.
export async function fileLink(supabase: Supabase, fileId: string) {
  const { data } = await supabase.rpc("open_application_file", { p_file_id: fileId });
  const file = data?.[0];
  if (!file) return null;
  const { data: link } = await createAdminClient().storage.from(file.bucket).createSignedUrl(file.path, LINK_SECONDS);
  return link?.signedUrl ?? null;
}

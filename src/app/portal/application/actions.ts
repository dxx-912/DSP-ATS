"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { FILE_KINDS, refusal, type Answers } from "@/lib/applications/config";
import { requireRushee } from "@/lib/auth/viewer";
import { attachFile, ownPath, uploadLink } from "@/lib/data/application-files";
import { createClient } from "@/lib/supabase/server";

const kindSchema = z.enum(FILE_KINDS);

// Step 1 of an upload: where to send the file. Step 2 is the phone sending it to storage.
export async function startUpload(kind: string): Promise<{ error: string } | { path: string; url: string }> {
  const k = kindSchema.parse(kind);
  const viewer = await requireRushee();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_application");
  if (!data?.[0]?.editable) return { error: "Your application cannot be changed right now. Reload the page." };
  return (await uploadLink(viewer.rushee.cycle_id, viewer.rushee.id, k)) ?? { error: "Upload failed. Try again." };
}

// Step 3: check the file and put it on the application.
export async function finishUpload(kind: string, path: string, name: string): Promise<{ error?: string }> {
  const k = kindSchema.parse(kind);
  const viewer = await requireRushee();
  if (!ownPath(viewer.rushee.cycle_id, viewer.rushee.id, k, z.string().max(300).parse(path))) return { error: "Upload failed. Try again." };
  const fileName = z.string().parse(name).trim().slice(-200) || `${k}.pdf`;
  const problem = await attachFile(viewer.rushee.id, k, path, fileName);
  if (problem) {
    if (problem === "not a pdf") return { error: "That file is not a PDF. Save it as a PDF and try again." };
    if (problem === "too big") return { error: "The file must be under 10 MB." };
    return { error: refusal(problem) ?? "Upload failed. Try again." };
  }
  revalidatePath("/portal");
  revalidatePath("/portal/application");
  return {};
}

export async function submitApplication(rusheeId: string, answers: Answers): Promise<{ error?: string }> {
  const parsed = z.object({ rusheeId: z.string().uuid(), answers: z.record(z.string().uuid(), z.string().max(10_000)) }).safeParse({ rusheeId, answers });
  if (!parsed.success) return { error: "Could not read your answers. Reload the page." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_application", { p_rushee_id: parsed.data.rusheeId, p_answers: parsed.data.answers });
  // Already submitted: an earlier try arrived and its reply was lost. The page shows it.
  if (error && !/already submitted/i.test(error.message)) return { error: refusal(error.message) ?? "Could not submit. Try again." };
  revalidatePath("/portal");
  revalidatePath("/portal/application");
  return {};
}

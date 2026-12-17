import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { removePhoto, uploadPhoto } from "@/lib/data/photos";
import { YEARS } from "@/lib/status";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ProfileFormState = { error?: string; fieldErrors?: Record<string, string>; saved?: boolean };

const schema = z.object({
  fullName: z.string().trim().min(1, "Enter your full name").max(120),
  preferredName: z.string().trim().max(80),
  pronouns: z.string().trim().max(40),
  phone: z
    .string()
    .trim()
    .min(1, "Enter your phone number")
    .max(30)
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a 10 digit phone number"),
  year: z.enum(YEARS, { message: "Choose your year" }),
  major: z.string().trim().min(1, "Enter your major").max(80),
});

export function parseProfile(formData: FormData) {
  const parsed = schema.safeParse({
    fullName: formData.get("fullName") ?? "",
    preferredName: formData.get("preferredName") ?? "",
    pronouns: formData.get("pronouns") ?? "",
    phone: formData.get("phone") ?? "",
    year: formData.get("year") ?? "",
    major: formData.get("major") ?? "",
  });
  if (parsed.success) return { data: parsed.data };
  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
  return { fieldErrors };
}

export const toRpcArgs = (p: z.infer<typeof schema>) => ({
  p_full_name: p.fullName,
  p_preferred_name: p.preferredName,
  p_pronouns: p.pronouns,
  p_phone: p.phone,
  p_year: p.year,
  p_major: p.major,
});

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function photoFrom(formData: FormData): File | null {
  const f = formData.get("photo");
  return f instanceof File && f.size > 0 ? f : null;
}

// Uploads to the rushee's own folder, then points their record at it. The database checks
// the path and the edit lock, and the upload is removed if it refuses.
// cycleId and rusheeId must come from the signed in rushee's own row.
export async function saveRegistrationPhoto(
  supabase: Supabase,
  cycleId: string,
  rusheeId: string,
  file: File,
): Promise<string | null> {
  const ext = TYPES[file.type];
  if (!ext) return "Use a JPG, PNG or WebP photo";
  if (file.size > 5 * 1024 * 1024) return "Photo must be under 5 MB";
  const path = `${cycleId}/${rusheeId}/registration-${randomUUID().slice(0, 8)}.${ext}`;
  if (!(await uploadPhoto(path, file))) return "Photo upload failed. Try again.";
  const { error: setError } = await supabase.rpc("set_my_registration_photo", { p_path: path });
  if (setError) {
    await removePhoto(path);
    return "Photo upload failed. Try again.";
  }
  return null;
}

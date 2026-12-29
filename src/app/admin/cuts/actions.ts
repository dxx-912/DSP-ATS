"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/viewer";
import { sendReleaseEmails } from "@/lib/email/release-emails";
import { createClient } from "@/lib/supabase/server";

// A cut and its release are two actions on purpose. The database functions check the
// admin role, keep the rules and write the audit log.

export type CutState = { error?: string };

const uuid = z.string().uuid();
const cutNumber = z.union([z.literal(1), z.literal(2)]);

function friendly(message: string) {
  if (/admin access required/i.test(message)) return "Only admins can do this.";
  if (/settle the tie/i.test(message)) return "Choose who moves on from the tie at the cutoff first.";
  if (/another admin changed|changed since you reviewed/i.test(message)) return "This cut was changed since you opened it. Reload the page and check it again.";
  if (/joined after/i.test(message)) return "Someone registered after this cut was made. Open the cut, decide on them and save it again.";
  if (/has been released/i.test(message)) return "This cut has already been released.";
  if (/^close voting for|^release cut 1|^at least one person|^make the cut/i.test(message)) return `${message}.`;
  return "Could not save. Reload the page to see where this stands.";
}

export async function saveCut(cut: number, advance: string[], byHand: string[], revision: number): Promise<CutState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_cut", {
    p_cut: cutNumber.parse(cut),
    p_advance: z.array(uuid).max(1000).parse(advance),
    p_by_hand: z.array(uuid).max(1000).parse(byHand),
    p_revision: z.number().int().min(0).parse(revision),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return {};
}

// Publishes first. The emails go out after the answer, so a mail problem cannot undo it.
export async function releaseCut(cut: number, revision: number): Promise<CutState> {
  const supabase = await createClient();
  const { data: cutId, error } = await supabase.rpc("release_cut", { p_cut: cutNumber.parse(cut), p_revision: z.number().int().parse(revision) });
  if (error) return { error: friendly(error.message) };
  after(() => sendReleaseEmails(cutId).catch((e) => console.error("release emails", e)));
  revalidatePath("/", "layout");
  return {};
}

export async function retryEmails(cutId: string): Promise<CutState> {
  await requireAdmin();
  const id = uuid.parse(cutId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("retry_release_emails", { p_cut_id: id });
  if (error) return { error: friendly(error.message) };
  after(() => sendReleaseEmails(id).catch((e) => console.error("release emails", e)));
  revalidatePath("/admin/cuts", "layout");
  return {};
}

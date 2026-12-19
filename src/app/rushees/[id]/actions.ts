"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Comments on a rushee's profile. The database checks who may write, every time.

export type CommentResult = { error?: string };

const id = z.string().uuid();
const body = z.string().max(4000);

function friendly(message: string): string {
  if (/write something/i.test(message)) return "Write something first.";
  if (/1000 characters/i.test(message)) return "Keep it under 1000 characters.";
  if (/approved actives only/i.test(message)) return "Only approved actives can comment.";
  if (/not found/i.test(message)) return "That comment is gone. Reload the page.";
  return "Could not save. Try again.";
}

export async function addComment(rusheeId: string, text: string): Promise<CommentResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_comment", { p_rushee_id: id.parse(rusheeId), p_body: body.parse(text) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/rushees/${rusheeId}`);
  return {};
}

export async function editComment(rusheeId: string, commentId: string, text: string): Promise<CommentResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("edit_comment", { p_comment_id: id.parse(commentId), p_body: body.parse(text) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/rushees/${id.parse(rusheeId)}`);
  return {};
}

export async function deleteComment(rusheeId: string, commentId: string): Promise<CommentResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_comment", { p_comment_id: id.parse(commentId) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/rushees/${id.parse(rusheeId)}`);
  return {};
}

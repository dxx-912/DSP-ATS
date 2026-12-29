"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fromLocalInput } from "@/lib/time";

// Every write runs as the signed in admin. RLS and the database functions check the
// role and write the audit log, so nothing here is trusted on its own.

export type FormState = { error?: string; savedAt?: number };

const uuid = z.string().uuid();

function friendly(message: string) {
  if (/admin access required|row-level security|permission denied/i.test(message)) return "Only admins can do this.";
  if (/close the current cycle/i.test(message)) return "Close the current active cycle first.";
  if (/round 3 needs a start time/i.test(message)) return "Give Round 3 a start time first. Profile edits close when it starts.";
  if (/voting has opened/i.test(message)) return "Voting has opened for this round, so its votes per active are locked.";
  if (/duplicate key.*cycles_name/i.test(message)) return "A cycle with that name already exists.";
  if (/ends_at|check constraint "events_check"/i.test(message)) return "End time must be after the start time.";
  return "Could not save. Try again.";
}

function done(error: { message: string } | null): FormState {
  revalidatePath("/admin/cycle");
  revalidatePath("/home");
  return error ? { error: friendly(error.message) } : { savedAt: Date.now() };
}

export async function saveCycle(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({ id: uuid, name: z.string().trim().min(1, "Name is required").max(60) })
    .safeParse({ id: fd.get("id"), name: fd.get("name") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase
    .from("cycles")
    .update({ name: parsed.data.name, registration_open: fd.get("registration_open") === "on" })
    .eq("id", parsed.data.id);
  return done(error);
}

export async function saveEvent(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      id: uuid,
      name: z.string().trim().min(1, "Name is required").max(80),
      location: z.string().trim().max(120),
      starts_at: z.string(),
      ends_at: z.string(),
      vote_budget: z.coerce.number().int().min(1).max(20),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const starts = d.starts_at ? fromLocalInput(d.starts_at) : null;
  const ends = d.ends_at ? fromLocalInput(d.ends_at) : null;
  if (starts && ends && ends <= starts) return { error: "End time must be after the start time." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("events")
    .update({
      name: d.name,
      location: d.location || null,
      starts_at: starts,
      ends_at: ends,
      voting_enabled: fd.get("voting_enabled") === "on",
      vote_budget: d.vote_budget,
    })
    .eq("id", d.id);
  return done(error);
}

export async function saveTemplate(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      id: uuid,
      title: z.string().trim().min(1, "Title is required").max(80),
      body: z.string().trim().max(1000),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { id, ...rest } = parsed.data;
  const { error } = await supabase.from("status_templates").update(rest).eq("id", id);
  return done(error);
}

export async function createCycle(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = z.string().trim().min(1).max(60).safeParse(fd.get("name"));
  if (!name.success) return { error: "Enter a name, like Spring 2027." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_cycle", { p_name: name.data });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/admin/cycle");
  redirect(`/admin/cycle?id=${data.id}`);
}

export async function setCycleStatus(id: string, to: "active" | "closed"): Promise<FormState> {
  const cycleId = uuid.parse(id);
  const supabase = await createClient();
  const { error } =
    to === "active"
      ? await supabase.rpc("activate_cycle", { p_cycle_id: cycleId })
      : await supabase.rpc("close_cycle", { p_cycle_id: cycleId });
  return done(error);
}

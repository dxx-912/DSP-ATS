import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/database.types";

export type Viewer = {
  userId: string;
  email: string;
  profile: Tables<"profiles"> | null;
  member: Tables<"members"> | null;
};

// Who is signed in, read once per request. This is for routing and UI only.
// Every query still runs as the user, so RLS decides what they can actually read.
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;

  const [{ data: profile }, { data: member }] = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("members").select("*").eq("user_id", userId).maybeSingle(),
  ]);

  return {
    userId,
    email: (claimsData?.claims?.email as string | undefined) ?? profile?.email ?? "",
    profile,
    member,
  };
});

export const isApprovedMember = (v: Viewer | null) => v?.member?.status === "approved";
export const isAdmin = (v: Viewer | null) =>
  v?.member?.status === "approved" && v.member.role === "admin";

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

export async function requireMember(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!isApprovedMember(viewer)) redirect("/");
  return viewer;
}

export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!isAdmin(viewer)) redirect("/");
  return viewer;
}

export function displayName(profile: Pick<Tables<"profiles">, "preferred_name" | "full_name" | "email"> | null) {
  if (!profile) return "";
  return profile.preferred_name || profile.full_name || profile.email;
}

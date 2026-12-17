import { Suspense } from "react";
import { Users } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { EmptyState, Loading, Page } from "@/components/ui";
import { isAdmin, requireMember } from "@/lib/auth/viewer";
import { currentOrNextEvent, getActiveCycle } from "@/lib/data/cycle";
import { signPhotos } from "@/lib/data/photos";
import { createClient } from "@/lib/supabase/server";
import { Roster, type RosterRow } from "./roster";

export default function RusheesPage() {
  return (
    <Suspense fallback={<><MemberHeader /><Page size="wide" title="Rushees"><Loading rows={8} /></Page></>}>
      <Rushees />
    </Suspense>
  );
}

async function Rushees() {
  const viewer = await requireMember();
  const admin = isAdmin(viewer);
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);

  if (!active) {
    return (
      <>
        <MemberHeader isAdmin={admin} />
        <Page size="wide" title="Rushees">
          <EmptyState icon={<Users className="size-5" aria-hidden />} title="No active cycle" />
        </Page>
      </>
    );
  }

  const votingEvents = active.events.filter((e) => e.voting_enabled && e.round_number <= 3);
  const [{ data: rushees }, { data: checkIns }] = await Promise.all([
    supabase
      .from("rushees")
      .select("id, year, major, registration_photo_path, profiles(full_name, preferred_name, pronouns), rushee_pipeline(internal_status, current_round)")
      .eq("cycle_id", active.cycle.id),
    supabase.from("check_ins").select("rushee_id, event_id").in("event_id", active.events.map((e) => e.id)),
  ]);

  const photos = await signPhotos(supabase, (rushees ?? []).map((r) => r.registration_photo_path));
  const attended = new Map<string, Set<string>>();
  for (const c of checkIns ?? []) {
    if (!attended.has(c.rushee_id)) attended.set(c.rushee_id, new Set());
    attended.get(c.rushee_id)!.add(c.event_id);
  }

  const rows: RosterRow[] = (rushees ?? [])
    .map((r) => ({
      id: r.id,
      name: r.profiles?.full_name ?? "Unknown",
      preferred: r.profiles?.preferred_name ?? null,
      pronouns: r.profiles?.pronouns ?? null,
      year: r.year,
      major: r.major,
      photo: r.registration_photo_path ? photos.get(r.registration_photo_path) ?? null : null,
      status: r.rushee_pipeline?.internal_status ?? "active",
      attended: votingEvents.map((e) => attended.get(r.id)?.has(e.id) ?? false),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const current = currentOrNextEvent(active.events, active.now);

  return (
    <>
      <MemberHeader isAdmin={admin} />
      <Page size="wide" title="Rushees" description={`${active.cycle.name} · ${rows.length} registered`}>
        <Roster
          rows={rows}
          rounds={votingEvents.map((e) => ({ id: e.id, name: e.name, round: e.round_number }))}
          currentEventIndex={votingEvents.findIndex((e) => e.id === current?.id)}
        />
      </Page>
    </>
  );
}

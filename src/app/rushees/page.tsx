import { Suspense } from "react";
import { Users } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { EmptyState, Loading, Page } from "@/components/ui";
import { isAdmin, isDoorActive, requireMember } from "@/lib/auth/viewer";
import { currentRound, getActiveCycle, isInRound } from "@/lib/data/cycle";
import { signSmallPhotos } from "@/lib/data/photos";
import { createClient } from "@/lib/supabase/server";
import { Gallery, type GalleryRow } from "./gallery";

export default function RusheesPage() {
  return (
    <Suspense fallback={<><MemberHeader /><Page size="wide" title="Rushees"><Loading rows={8} /></Page></>}>
      <Rushees />
    </Suspense>
  );
}

// Rushees in the current round, with that event's selfie first and the registration
// photo as a fallback. Lists load the small copies only.
async function Rushees() {
  const viewer = await requireMember();
  const admin = isAdmin(viewer);
  const supabase = await createClient();
  const [active, door] = await Promise.all([getActiveCycle(supabase), admin ? false : isDoorActive()]);

  if (!active) {
    return (
      <>
        <MemberHeader isAdmin={admin} door={door} />
        <Page size="wide" title="Rushees">
          <EmptyState icon={<Users className="size-5" aria-hidden />} title="No active cycle" />
        </Page>
      </>
    );
  }

  const { data } = await supabase
    .from("rushees")
    .select("id, year, major, registration_photo_path, profiles(full_name, preferred_name), rushee_pipeline(internal_status, current_round, cut_after_round)")
    .eq("cycle_id", active.cycle.id);
  const everyone = data ?? [];
  const round = currentRound(active.events, active.now, everyone.flatMap((r) => r.rushee_pipeline ?? []));
  const event = active.events.find((e) => e.round_number === round);
  const inRound = everyone.filter((r) => isInRound(r.rushee_pipeline, round));

  const { data: checkIns } = event
    ? await supabase.from("check_ins").select("rushee_id, photo_path").eq("event_id", event.id)
    : { data: [] };
  const here = new Map((checkIns ?? []).map((c) => [c.rushee_id, c.photo_path]));
  const photos = await signSmallPhotos(supabase, inRound.flatMap((r) => [here.get(r.id), r.registration_photo_path]));
  const url = (path: string | null | undefined) => (path ? photos.get(path) : undefined);

  const rows: GalleryRow[] = inRound
    .map((r) => ({
      id: r.id,
      name: r.profiles?.full_name ?? "Unknown",
      preferred: r.profiles?.preferred_name ?? null,
      year: r.year,
      major: r.major,
      photo: url(here.get(r.id)) ?? url(r.registration_photo_path) ?? null,
      here: here.has(r.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <MemberHeader isAdmin={admin} door={door} />
      <Page size="wide" title="Rushees" description={`${event?.name ?? active.cycle.name} · ${rows.length} in this round`}>
        <Gallery rows={rows} eventName={event && event.round_number <= 4 ? event.name : null} />
      </Page>
    </>
  );
}

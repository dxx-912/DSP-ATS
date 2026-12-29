import { Suspense } from "react";
import Link from "next/link";
import { Vote as VoteIcon } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { Avatar, Badge, EmptyState, List, Loading, Page, cx, focusRing } from "@/components/ui";
import { isAdmin, isDoorActive, requireMember } from "@/lib/auth/viewer";
import { getActiveCycle, type CycleEvent } from "@/lib/data/cycle";
import { signSmallPhotos } from "@/lib/data/photos";
import { createClient } from "@/lib/supabase/server";
import { VoteBoard } from "./vote-board";

export default function VotePage(props: PageProps<"/vote">) {
  return (
    <Suspense fallback={<><MemberHeader /><Page size="wide" title="Vote"><Loading rows={6} /></Page></>}>
      <Vote searchParams={props.searchParams} />
    </Suspense>
  );
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function Vote({ searchParams }: { searchParams: PageProps<"/vote">["searchParams"] }) {
  const viewer = await requireMember();
  const admin = isAdmin(viewer);
  const supabase = await createClient();
  const [active, door, { round }] = await Promise.all([getActiveCycle(supabase), admin ? false : isDoorActive(), searchParams]);
  const header = <MemberHeader isAdmin={admin} door={door} />;

  const open = active?.events.find((e) => e.voting_enabled && e.voting_state === "open");
  if (active && open) {
    return (
      <>
        {header}
        <OpenRound supabase={supabase} event={open} memberId={viewer.member!.id} />
      </>
    );
  }

  const closed = (active?.events ?? []).filter((e) => e.voting_enabled && e.voting_state === "closed").reverse();
  const shown = closed.find((e) => String(e.round_number) === round) ?? closed[0];
  return (
    <>
      {header}
      <Page size="wide" title={shown ? "Vote totals" : "Vote"} description={shown ? "Voting is closed. Totals only, never who voted." : undefined}>
        {shown ? (
          <>
            {closed.length > 1 && (
              <div className="mb-4 flex gap-2 overflow-x-auto">
                {closed.map((e) => (
                  <Link
                    key={e.id}
                    href={`/vote?round=${e.round_number}`}
                    aria-current={e.id === shown.id ? "page" : undefined}
                    className={cx(
                      "flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium",
                      e.id === shown.id ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface text-muted",
                      focusRing,
                    )}
                  >
                    {e.name}
                  </Link>
                ))}
              </div>
            )}
            <Totals supabase={supabase} event={shown} />
          </>
        ) : (
          <EmptyState icon={<VoteIcon className="size-5" aria-hidden />} title="Voting is not open">
            An admin opens voting at the event. Come back to this tab then.
          </EmptyState>
        )}
      </Page>
    </>
  );
}

async function OpenRound({ supabase, event, memberId }: { supabase: Supabase; event: CycleEvent; memberId: string }) {
  const [{ data: rushees }, { data: checkIns }, { data: mine }, { data: ballot }] = await Promise.all([
    supabase
      .from("rushees")
      .select("id, year, registration_photo_path, profiles(full_name, preferred_name), rushee_pipeline(internal_status, cut_after_round, votable_overrides)")
      .eq("cycle_id", event.cycle_id),
    supabase.from("check_ins").select("rushee_id, photo_path").eq("event_id", event.id),
    supabase.from("votes").select("rushee_id, count").eq("event_id", event.id),
    supabase.from("vote_ballots").select("revision").eq("event_id", event.id).maybeSingle(),
  ]);
  // The same rule the database uses. It checks again on every save.
  const here = new Map((checkIns ?? []).map((c) => [c.rushee_id, c.photo_path]));
  const people = (rushees ?? []).filter(({ id, rushee_pipeline: p }) => {
    const inRound = p && (p.internal_status !== "cut" || (p.cut_after_round ?? 0) >= event.round_number);
    return inRound && (here.has(id) || p.votable_overrides.includes(event.id));
  });
  const photos = await signSmallPhotos(supabase, people.flatMap((r) => [here.get(r.id), r.registration_photo_path]));
  const url = (path: string | null | undefined) => (path ? photos.get(path) : undefined);

  return (
    <Page size="wide" title={event.name} description="Voting is open. Change your votes any time until it closes." className="pb-52 md:pb-40">
      <VoteBoard
        key={`${memberId}:${event.id}`}
        eventId={event.id}
        voter={memberId}
        budget={event.vote_budget}
        stored={{ revision: ballot?.revision ?? 0, votes: Object.fromEntries((mine ?? []).map((v) => [v.rushee_id, v.count])) }}
        people={people
          .map((r) => ({
            id: r.id,
            name: r.profiles?.full_name ?? "Unknown",
            preferred: r.profiles?.preferred_name ?? null,
            year: r.year,
            photo: url(here.get(r.id)) ?? url(r.registration_photo_path) ?? null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name))}
      />
    </Page>
  );
}

async function Totals({ supabase, event }: { supabase: Supabase; event: CycleEvent }) {
  const [{ data: totals }, { data: rushees }, { data: checkIns }, { data: mine }] = await Promise.all([
    supabase.rpc("event_tallies", { p_event_id: event.id }),
    supabase.from("rushees").select("id, year, registration_photo_path, profiles(full_name)").eq("cycle_id", event.cycle_id),
    supabase.from("check_ins").select("rushee_id, photo_path").eq("event_id", event.id),
    supabase.from("votes").select("rushee_id, count").eq("event_id", event.id),
  ]);
  const of = new Map((rushees ?? []).map((r) => [r.id, r]));
  const selfie = new Map((checkIns ?? []).map((c) => [c.rushee_id, c.photo_path]));
  const own = new Map((mine ?? []).map((v) => [v.rushee_id, v.count]));
  const rows = (totals ?? [])
    .flatMap((t) => { const r = of.get(t.rushee_id); return r ? [{ ...t, r, name: r.profiles?.full_name ?? "Unknown" }] : []; })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const photos = await signSmallPhotos(supabase, rows.flatMap(({ r }) => [selfie.get(r.id), r.registration_photo_path]));
  const url = (path: string | null | undefined) => (path ? photos.get(path) : undefined);

  if (rows.length === 0) return <EmptyState title="Nobody received votes this round" />;
  return (
    <List>
      {rows.map(({ r, name, total }) => (
        <li key={r.id}>
          <Link href={`/rushees/${r.id}`} className={cx("flex items-center gap-3 px-4 py-2.5", focusRing)}>
            <Avatar src={url(selfie.get(r.id)) ?? url(r.registration_photo_path)} name={name} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium break-words">{name}</span>
              <span className="block text-xs text-muted">{r.year}</span>
            </span>
            {own.has(r.id) && <Badge tone="purple">You gave {own.get(r.id)}</Badge>}
            <span className="tabular w-8 shrink-0 text-right text-lg font-semibold">{total}</span>
          </Link>
        </li>
      ))}
    </List>
  );
}

import { Suspense } from "react";
import Link from "next/link";
import { CalendarPlus, ChevronRight, Clock, MapPin, Settings2 } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { Avatar, Badge, ButtonLink, Card, EmptyState, List, Loading, Meter, Page, Section, Stat, cx, focusRing } from "@/components/ui";
import { displayName, isAdmin, isDoorActive, requireMember } from "@/lib/auth/viewer";
import { currentOrNextEvent, getActiveCycle, isLive, type CycleEvent } from "@/lib/data/cycle";
import { signSmallPhotos } from "@/lib/data/photos";
import { VOTING } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";
import { daysAgo, formatDay, formatEventWhen } from "@/lib/time";

export default function HomePage() {
  return (
    <Suspense fallback={<><MemberHeader /><Page size="wide"><Loading rows={4} /></Page></>}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const viewer = await requireMember();
  const admin = isAdmin(viewer);
  const supabase = await createClient();
  const [active, door] = await Promise.all([getActiveCycle(supabase), admin ? false : isDoorActive()]);

  if (!active) {
    return (
      <>
        <MemberHeader isAdmin={admin} door={door} />
        <Page size="wide" eyebrow={`Hi, ${displayName(viewer.profile)}`} title="No active cycle">
          <EmptyState
            icon={<CalendarPlus className="size-5" aria-hidden />}
            title="Rush has not started"
            action={admin && <ButtonLink href="/admin/cycle">Set up a cycle</ButtonLink>}
          >
            The roster, voting and profiles show up here once an admin activates a cycle.
          </EmptyState>
        </Page>
      </>
    );
  }

  const { cycle, events, now } = active;
  const voting = events.find((e) => e.voting_enabled && e.voting_state === "open");
  // The round taking votes comes first, even after its event has ended.
  const featured = voting ?? currentOrNextEvent(events, now) ?? events[events.length - 1];

  const weekAgo = daysAgo(7, now);
  const [rusheeCount, newThisWeek, checkInCounts, pendingCount, participation, myVotes, recent] = await Promise.all([
    supabase.from("rushees").select("id", { count: "exact", head: true }).eq("cycle_id", cycle.id).then((r) => r.count ?? 0),
    supabase.from("rushees").select("id", { count: "exact", head: true }).eq("cycle_id", cycle.id).gte("created_at", weekAgo).then((r) => r.count ?? 0),
    Promise.all(
      events.map((e) =>
        supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", e.id).then((r) => [e.id, r.count ?? 0] as const),
      ),
    ).then((pairs) => new Map(pairs)),
    admin
      ? (cycle.is_test
          ? supabase.from("members").select("id, profiles!inner(is_test, test_personas!inner(cycle_id))", { count: "exact", head: true }).eq("status", "pending").eq("profiles.test_personas.cycle_id", cycle.id)
          : supabase.from("members").select("id, profiles!inner(is_test)", { count: "exact", head: true }).eq("status", "pending").eq("profiles.is_test", false)
        ).then((r) => r.count ?? 0)
      : Promise.resolve(0),
    featured && admin
      ? supabase.rpc("event_participation", { p_event_id: featured.id }).then((r) => r.data?.[0] ?? null)
      : Promise.resolve(null),
    featured
      ? supabase.from("votes").select("count").eq("event_id", featured.id).then((r) => (r.data ?? []).reduce((s, v) => s + v.count, 0))
      : Promise.resolve(0),
    supabase
      .from("rushees")
      .select("id, created_at, registration_photo_path, profiles(full_name, preferred_name)")
      .eq("cycle_id", cycle.id)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const recentRows = recent.data ?? [];
  const photos = await signSmallPhotos(supabase, recentRows.map((r) => r.registration_photo_path));
  const featuredCheckIns = featured ? checkInCounts.get(featured.id) ?? 0 : 0;

  return (
    <>
      <MemberHeader isAdmin={admin} door={door} />
      <Page
        size="wide"
        eyebrow={`Hi, ${displayName(viewer.profile)}`}
        title={`${cycle.name} rush`}
        actions={
          admin && (
            <ButtonLink href="/admin/cycle" variant="secondary" size="sm">
              <Settings2 className="size-4" aria-hidden /> Setup
            </ButtonLink>
          )
        }
      >
        {featured && (
          <FeaturedEvent
            event={featured}
            now={now}
            checkIns={featuredCheckIns}
            rushees={rusheeCount}
            participation={participation}
            myVotes={myVotes}
          />
        )}

        {voting && (
          <ButtonLink href="/vote" size="lg" className="mt-4 w-full">
            {myVotes < voting.vote_budget ? `Vote, ${voting.vote_budget - myVotes} left` : "Change your votes"}
          </ButtonLink>
        )}

        <div className="mt-4 mb-7 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Rushees" value={rusheeCount} sub={`${newThisWeek} new this week`} />
          <Stat
            label="Registration"
            value={cycle.registration_open ? "Open" : "Closed"}
            sub={cycle.registration_open ? "Rushees can sign up" : "No new sign ups"}
          />
          {events
            .filter((e) => e.voting_enabled && e.id !== featured?.id && e.starts_at && new Date(e.starts_at) < now)
            .slice(-1)
            .map((e) => (
              <Stat key={e.id} label={e.name} value={checkInCounts.get(e.id) ?? 0} sub="checked in" />
            ))}
          {admin ? (
            <Link href="/admin/members" className={cx("rounded-2xl", focusRing)}>
              <Stat
                label="Member requests"
                value={pendingCount}
                sub={pendingCount ? "Waiting for approval" : "All caught up"}
                tone={pendingCount ? "gold" : undefined}
                className="h-full transition-colors hover:border-border-strong"
              />
            </Link>
          ) : (
            <Stat label="Your votes" value={featured?.voting_enabled ? `${myVotes} of ${featured.vote_budget}` : "None"} sub={featured?.name} />
          )}
        </div>

        <Section title="Rounds">
          <List>
            {events.map((e) => (
              <RoundRow key={e.id} event={e} now={now} checkIns={checkInCounts.get(e.id) ?? 0} featured={e.id === featured?.id} />
            ))}
          </List>
        </Section>

        <Section
          title="Recently registered"
          action={
            <Link href="/rushees" className={cx("flex items-center gap-0.5 rounded text-sm font-medium text-accent", focusRing)}>
              All {rusheeCount} <ChevronRight className="size-4" aria-hidden />
            </Link>
          }
        >
          <Card className="overflow-x-auto p-3">
            <ul className="flex gap-3">
              {recentRows.map((r) => {
                const name = r.profiles?.preferred_name || r.profiles?.full_name || "Rushee";
                return (
                  <li key={r.id} className="w-16 shrink-0 text-center">
                    <Link href={`/rushees/${r.id}`} className={cx("block rounded-xl", focusRing)}>
                      <Avatar src={r.registration_photo_path ? photos.get(r.registration_photo_path) : null} name={r.profiles?.full_name ?? name} size="lg" />
                      <span className="mt-1.5 block truncate text-xs font-medium">{name.split(" ")[0]}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </Section>
      </Page>
    </>
  );
}

function FeaturedEvent({
  event,
  now,
  checkIns,
  rushees,
  participation,
  myVotes,
}: {
  event: CycleEvent;
  now: Date;
  checkIns: number;
  rushees: number;
  participation: { voters: number; members: number } | null;
  myVotes: number;
}) {
  const live = isLive(event, now);
  const voting = VOTING[event.voting_state];
  return (
    <Card className="overflow-hidden p-0">
      <div className="relative bg-gradient-to-br from-hero to-hero-2 p-4 text-hero-foreground sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-white/70">{live ? "Happening now" : "Next up"} · Round {event.round_number}</p>
          {live && <Badge tone="gold" dot pulse className="bg-gold text-[#1d1405]">Live</Badge>}
        </div>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight">{event.name}</h2>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/80">
          <span className="flex items-center gap-1.5"><Clock className="size-4" aria-hidden />{formatEventWhen(event.starts_at, event.ends_at, now)}</span>
          {event.location && <span className="flex items-center gap-1.5"><MapPin className="size-4" aria-hidden />{event.location}</span>}
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-border">
        <div className="p-4">
          <p className="text-xs font-medium text-muted">Checked in</p>
          <p className="tabular mt-1 text-2xl font-semibold tracking-tight">
            {checkIns}
            <span className="text-sm font-normal text-muted"> / {rushees}</span>
          </p>
          <Meter value={checkIns} max={rushees} className="mt-2.5" />
        </div>
        <div className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted">Voting</p>
            {event.voting_enabled && <Badge tone={voting.tone} dot={event.voting_state === "open"}>{voting.label}</Badge>}
          </div>
          {!event.voting_enabled ? (
            <p className="mt-1 text-sm text-muted">No voting this round</p>
          ) : participation ? (
            <>
              <p className="tabular mt-1 text-2xl font-semibold tracking-tight">
                {participation.voters}
                <span className="text-sm font-normal text-muted"> / {participation.members} voted</span>
              </p>
              <Meter value={participation.voters} max={participation.members} className="mt-2.5" />
            </>
          ) : (
            <>
              <p className="tabular mt-1 text-2xl font-semibold tracking-tight">
                {myVotes}
                <span className="text-sm font-normal text-muted"> / {event.vote_budget} used</span>
              </p>
              <Meter value={myVotes} max={event.vote_budget} className="mt-2.5" />
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

function RoundRow({ event, now, checkIns, featured }: { event: CycleEvent; now: Date; checkIns: number; featured: boolean }) {
  const live = isLive(event, now);
  const done = Boolean(event.ends_at && new Date(event.ends_at) < now);
  return (
    <li className={cx("flex items-center gap-3 px-4 py-3", featured && "bg-accent-soft/50")}>
      <span
        className={cx(
          "tabular flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
          live ? "bg-gold text-[#1d1405]" : done ? "bg-primary text-primary-foreground" : "bg-surface-2 text-muted",
        )}
      >
        {event.round_number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{event.name}</p>
        <p className="truncate text-xs text-muted">
          {event.starts_at ? formatDay(event.starts_at) : "Date to be set"}
          {event.location && ` · ${event.location}`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {(done || live) && <span className="tabular hidden text-xs text-muted sm:inline">{checkIns} in</span>}
        {event.voting_enabled && event.voting_state !== "not_started" ? (
          <Badge tone={VOTING[event.voting_state].tone} dot={event.voting_state === "open"}>
            {event.voting_state === "open" ? "Voting" : "Closed"}
          </Badge>
        ) : live ? (
          <Badge tone="gold">Live</Badge>
        ) : done ? (
          <Badge>Done</Badge>
        ) : (
          <Badge>Upcoming</Badge>
        )}
      </div>
    </li>
  );
}

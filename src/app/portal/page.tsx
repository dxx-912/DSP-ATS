import { Suspense } from "react";
import { Camera, Check, ChevronRight, Clock, FileText, MapPin, Pencil } from "lucide-react";
import { Header } from "@/components/header";
import { Avatar, Badge, ButtonLink, Card, Skeleton, cx, focusRing } from "@/components/ui";
import { displayName, requireRushee } from "@/lib/auth/viewer";
import { currentOrNextEvent, getActiveCycle, isLive, type CycleEvent } from "@/lib/data/cycle";
import { signPhotos } from "@/lib/data/photos";
import { RELEASED } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatEventWhen } from "@/lib/time";
import Link from "next/link";
import { CheckInCard } from "./check-in-card";

export default function PortalPage(props: PageProps<"/portal">) {
  return (
    <>
      <Header hero />
      <Suspense fallback={<PortalSkeleton />}>
        <Portal searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

function PortalSkeleton() {
  return (
    <>
      <div className="bg-hero pb-16">
        <div className="mx-auto flex max-w-md items-center gap-4 px-4 pt-4">
          <div className="size-20 rounded-full bg-white/10" />
          <div className="space-y-2">
            <div className="h-3 w-24 rounded bg-white/10" />
            <div className="h-7 w-40 rounded bg-white/10" />
          </div>
        </div>
      </div>
      <div className="mx-auto -mt-10 max-w-md space-y-4 px-4">
        <Skeleton className="h-36" />
        <Skeleton className="h-40" />
      </div>
    </>
  );
}

const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${q}, UCLA`)}`;

async function Portal({ searchParams }: { searchParams: PageProps<"/portal">["searchParams"] }) {
  const viewer = await requireRushee();
  const { welcome } = await searchParams;
  const supabase = await createClient();

  const [active, { data: release }, { data: checkIns }, photos, { data: applications }] = await Promise.all([
    getActiveCycle(supabase),
    supabase.from("rushee_releases").select("*").eq("rushee_id", viewer.rushee.id).maybeSingle(),
    supabase.from("check_ins").select("event_id").eq("rushee_id", viewer.rushee.id),
    signPhotos(supabase, [viewer.rushee.registration_photo_path]),
    // Empty unless the Cut 2 release opened it to them.
    supabase.rpc("my_application"),
  ]);

  const now = active?.now ?? new Date();
  const status = release ? RELEASED[release.released_status] : RELEASED.registered;
  const finished = release?.released_status === "not_moving_forward" || release?.released_status === "final_decision";
  const invitedThrough = release?.released_round ?? 2;
  const events = (active?.events ?? []).filter((e) => e.round_number <= invitedThrough);
  const next = finished ? null : currentOrNextEvent(events, now);
  // Check-in is open for an event they are invited to.
  const checkInEvent = finished ? undefined : events.find((e) => e.checkin_open);
  const attended = new Set((checkIns ?? []).map((c) => c.event_id));
  const photoUrl = viewer.rushee.registration_photo_path ? photos.get(viewer.rushee.registration_photo_path) : null;
  const name = displayName(viewer.profile);
  const first = (viewer.profile?.preferred_name || viewer.profile?.full_name || "").split(" ")[0];
  const editOpen = !(active?.events ?? []).some(
    (e) => e.round_number >= 3 && e.starts_at && new Date(e.starts_at) <= now,
  );

  return (
    <>
      <div className="bg-gradient-to-b from-hero to-hero-2 pb-16 text-hero-foreground">
        <div className="mx-auto flex max-w-md items-center gap-4 px-4 pt-3">
          <Link href="/portal/profile" className={cx("relative shrink-0 rounded-full", focusRing)} aria-label="Edit profile">
            <Avatar src={photoUrl} name={name} size="xl" className="ring-[3px] ring-gold/80" />
            {!photoUrl && (
              <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border-2 border-hero bg-gold text-[#1d1405]">
                <Camera className="size-4" aria-hidden />
              </span>
            )}
          </Link>
          <div className="min-w-0">
            <p className="text-sm font-medium text-gold-bright">{active?.cycle.name} rush</p>
            <h1 className="mt-0.5 truncate font-display text-[2.5rem] leading-none tracking-tight">
              {welcome ? "Welcome" : "Hi"}, {first}
            </h1>
          </div>
        </div>
      </div>

      <main className="mx-auto -mt-10 w-full max-w-md flex-1 space-y-4 px-4 pb-16">
        {checkInEvent &&
          (attended.has(checkInEvent.id) ? (
            <Card className="flex items-center gap-3 p-5" role="status">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success text-white">
                <Check className="size-5" strokeWidth={3} aria-hidden />
              </span>
              <p className="font-semibold">You&apos;re checked in to {checkInEvent.name}</p>
            </Card>
          ) : (
            <CheckInCard eventName={checkInEvent.name} needsSelfie={checkInEvent.round_number <= 3} />
          ))}

        <Card className="p-5 shadow-pop">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-muted">Your status</p>
            <Badge tone={status.tone} dot>{status.label}</Badge>
          </div>
          <h2 className="mt-3 text-xl font-semibold tracking-tight">{release?.title ?? "You're registered"}</h2>
          {release?.message && <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{release.message}</p>}
          {release?.released_at && (
            <p className="tabular mt-3 text-xs text-subtle">Updated {formatDateTime(release.released_at)}</p>
          )}
        </Card>

        {!photoUrl && (
          <Link
            href="/portal/profile"
            className={cx("flex items-center gap-3 rounded-2xl border border-gold/40 bg-gold-soft p-4 text-gold-ink", focusRing)}
          >
            <Camera className="size-5 shrink-0" aria-hidden />
            <span className="flex-1 text-sm">
              <span className="block font-semibold">Add your photo</span>
              Actives meet a lot of people. A photo helps them remember you.
            </span>
            <ChevronRight className="size-5 shrink-0" aria-hidden />
          </Link>
        )}

        {next && <NextEvent event={next} now={now} />}

        {applications?.[0] && <ApplicationCard app={applications[0]} />}

        {events.length > 0 && (
          <Card className="p-0">
            <h2 className="px-5 pt-4 pb-1 text-sm font-semibold">Your schedule</h2>
            <ol className="px-5 pb-3">
              {events.map((e, i) => (
                <ScheduleRow key={e.id} event={e} now={now} attended={attended.has(e.id)} last={i === events.length - 1} />
              ))}
            </ol>
          </Card>
        )}

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Your profile</h2>
            {editOpen && (
              <ButtonLink href="/portal/profile" variant="ghost" size="sm" className="-mr-2">
                <Pencil className="size-3.5" aria-hidden /> Edit
              </ButtonLink>
            )}
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            <dt className="text-muted">Name</dt>
            <dd className="text-right font-medium">
              {viewer.profile?.full_name}
              {viewer.profile?.pronouns && <span className="font-normal text-muted"> · {viewer.profile.pronouns}</span>}
            </dd>
            <dt className="text-muted">Year</dt>
            <dd className="text-right font-medium">{viewer.rushee.year}</dd>
            <dt className="text-muted">Major</dt>
            <dd className="text-right font-medium">{viewer.rushee.major}</dd>
            <dt className="text-muted">Phone</dt>
            <dd className="tabular text-right font-medium">{viewer.profile?.phone}</dd>
            <dt className="text-muted">Email</dt>
            <dd className="truncate text-right font-medium">{viewer.email}</dd>
          </dl>
          {!editOpen && <p className="mt-4 text-xs text-muted">Profile edits closed when Professional Night started.</p>}
        </Card>

        <p className="pt-2 text-center text-xs text-subtle">Questions? Reach out to the Rush Chair.</p>
      </main>
    </>
  );
}

type Application = { status: "draft" | "submitted" | "reopened" | null; submitted_at: string | null; deadline: string | null; editable: boolean };

function ApplicationCard({ app }: { app: Application }) {
  const due = app.deadline ? `Submit by ${formatDateTime(app.deadline)}.` : "The deadline will be announced.";
  const view =
    app.status === "submitted"
      ? { badge: "Submitted", tone: "success" as const, title: "We have your application", detail: `Submitted ${formatDateTime(app.submitted_at!)}.`, action: "View it" }
      : app.status === "reopened"
        ? { badge: "Reopened", tone: "gold" as const, title: "You can edit your application", detail: "Submit again when you are done.", action: "Open application" }
        : app.editable
          ? { badge: "Open", tone: "gold" as const, title: "Fill in your application", detail: `Short answers, your resume and your transcript. ${due}`, action: app.status ? "Continue" : "Start application" }
          : { badge: "Closed", tone: "neutral" as const, title: "The deadline has passed", detail: "Contact the Rush Chair if you still want to submit.", action: "View it" };
  return (
    <Card className="p-5" data-application>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-muted">Your application</p>
        <Badge tone={view.tone} dot>{view.badge}</Badge>
      </div>
      <h2 className="mt-2 flex items-center gap-2 text-xl font-semibold tracking-tight">
        <FileText className="size-5 shrink-0 text-muted" aria-hidden />
        {view.title}
      </h2>
      <p className="tabular mt-1.5 text-[15px] leading-relaxed text-muted">{view.detail}</p>
      <ButtonLink href="/portal/application" size="lg" variant={app.editable ? "primary" : "secondary"} className="mt-4 w-full">{view.action}</ButtonLink>
    </Card>
  );
}

function NextEvent({ event, now }: { event: CycleEvent; now: Date }) {
  const live = isLive(event, now);
  return (
    <Card className={cx("overflow-hidden p-0", live && "border-gold/50")}>
      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-muted">{live ? "Happening now" : "Next up"}</p>
          {live ? <Badge tone="gold" dot pulse>Live</Badge> : <Badge>Round {event.round_number}</Badge>}
        </div>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">{event.name}</h2>
        <div className="mt-3 space-y-2 text-sm">
          <p className="flex items-center gap-2.5">
            <Clock className="size-4 shrink-0 text-muted" aria-hidden />
            {formatEventWhen(event.starts_at, event.ends_at, now)}
          </p>
          {event.location && (
            <a
              href={mapsUrl(event.location)}
              target="_blank"
              rel="noreferrer"
              className={cx("flex items-center gap-2.5 rounded text-accent underline-offset-4 hover:underline", focusRing)}
            >
              <MapPin className="size-4 shrink-0 text-muted" aria-hidden />
              {event.location}
            </a>
          )}
        </div>
      </div>
    </Card>
  );
}

function ScheduleRow({ event, now, attended, last }: { event: CycleEvent; now: Date; attended: boolean; last: boolean }) {
  const past = Boolean(event.ends_at && new Date(event.ends_at) < now);
  const live = isLive(event, now);
  return (
    <li className="relative flex gap-3.5 py-2.5">
      {!last && <span aria-hidden className="absolute top-9 bottom-[-6px] left-[11px] w-px bg-border" />}
      <span
        className={cx(
          "relative mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
          attended ? "bg-success text-white" : live ? "bg-gold text-[#1d1405]" : past ? "bg-surface-2 text-subtle" : "border border-border-strong bg-surface text-muted",
        )}
      >
        {attended ? <Check className="size-3.5" strokeWidth={3} aria-label="Attended" /> : event.round_number}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className={cx("font-medium", past && !attended && "text-muted")}>{event.name}</p>
          {attended && <span className="text-xs font-medium text-success">Attended</span>}
          {live && !attended && <span className="text-xs font-medium text-gold-ink">Now</span>}
        </div>
        <p className="mt-0.5 text-xs text-muted">
          {formatEventWhen(event.starts_at, event.ends_at, now)}
          {event.location && ` · ${event.location}`}
        </p>
      </div>
    </li>
  );
}

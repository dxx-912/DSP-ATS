import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Minus } from "lucide-react";
import { z } from "zod";
import { UndoCheckIn } from "@/components/door/undo-check-in";
import { MemberHeader } from "@/components/header";
import { FileLink } from "@/components/rushee/file-link";
import { PhotoTile } from "@/components/rushee/photo-tile";
import { Badge, Card, List, Loading, Page, Section, TextLink, cx } from "@/components/ui";
import type { Answers } from "@/lib/applications/config";
import { isAdmin, isDoorActive, requireMember } from "@/lib/auth/viewer";
import { currentRound, getActiveCycle } from "@/lib/data/cycle";
import { signPhotos } from "@/lib/data/photos";
import { INTERNAL } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatEventWhen } from "@/lib/time";
import { CommentList, NewComment, type CommentRow } from "./comments";

export default function RusheePage(props: PageProps<"/rushees/[id]">) {
  return (
    <Suspense fallback={<><MemberHeader /><Page size="wide"><Loading rows={5} /></Page></>}>
      <RusheeProfile params={props.params} />
    </Suspense>
  );
}

// Everything the app knows about one rushee. Interview scores join this page when they are
// built. Transcripts never do: admins open those on the Applications screen.
async function RusheeProfile({ params }: { params: PageProps<"/rushees/[id]">["params"] }) {
  const viewer = await requireMember();
  const admin = isAdmin(viewer);
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const [active, door] = await Promise.all([getActiveCycle(supabase), admin ? false : isDoorActive()]);
  if (!active) notFound();
  const { data: rushee } = await supabase
    .from("rushees")
    .select("id, year, major, registration_photo_path, created_at, profiles(full_name, preferred_name, pronouns, phone, email), rushee_pipeline(internal_status, current_round, cut_after_round)")
    .eq("id", id)
    .eq("cycle_id", active.cycle.id)
    .maybeSingle();
  if (!rushee) notFound();

  const closed = active.events.filter((e) => e.voting_enabled && e.voting_state === "closed");
  const [{ data: checkIns }, { data: commentData }, { data: application }, { data: questions }, totals] = await Promise.all([
    supabase.from("check_ins").select("event_id, method, photo_path, created_at").eq("rushee_id", rushee.id),
    supabase.rpc("rushee_comments", { p_rushee_id: rushee.id }),
    supabase.from("applications").select("status, submitted_at, answers, application_files(id, kind, file_name, size_bytes)").eq("rushee_id", rushee.id).eq("application_files.kind", "resume").not("submitted_at", "is", null).maybeSingle(),
    supabase.from("application_questions").select("id, prompt").eq("cycle_id", active.cycle.id).order("sort_order").order("created_at").order("id"),
    // The database returns totals for closed rounds only.
    Promise.all(
      closed.map((e) =>
        supabase.rpc("event_tallies", { p_event_id: e.id }).eq("rushee_id", rushee.id).then((r) => [e.id, r.error ? null : r.data[0]?.total ?? 0] as const),
      ),
    ).then((pairs) => new Map(pairs)),
  ]);

  const comments = (commentData ?? []) as CommentRow[];
  const checkInOf = new Map((checkIns ?? []).map((c) => [c.event_id, c]));
  const pipeline = rushee.rushee_pipeline;
  const round = currentRound(active.events, active.now, pipeline ? [pipeline] : []);
  const name = rushee.profiles?.full_name ?? "Unknown";

  // This round's selfie first, then earlier selfies, newest first, then registration.
  const shots = [
    ...active.events
      .filter((e) => checkInOf.get(e.id)?.photo_path)
      .sort((a, b) => Number(b.round_number === round) - Number(a.round_number === round) || b.round_number - a.round_number)
      .map((e) => ({ label: e.name, path: checkInOf.get(e.id)!.photo_path! })),
    ...(rushee.registration_photo_path ? [{ label: "Registration", path: rushee.registration_photo_path }] : []),
  ];
  const urls = await signPhotos(supabase, shots.map((s) => s.path));
  const photos = shots.filter((s) => urls.has(s.path));
  const status = pipeline ? INTERNAL[pipeline.internal_status] : null;

  return (
    <>
      <MemberHeader isAdmin={admin} door={door} />
      <Page size="wide">
        <TextLink href="/rushees" className="mb-4 inline-flex h-9 items-center gap-1.5 text-sm text-muted">
          <ArrowLeft className="size-4" aria-hidden /> Rushees
        </TextLink>

        <div className="mb-6 flex gap-4">
          <div className="w-32 shrink-0 sm:w-44">
            <PhotoTile src={photos[0] && urls.get(photos[0].path)} name={name} />
          </div>
          <div className="min-w-0 flex-1 pt-1">
            <h1 className="text-xl leading-tight font-semibold tracking-tight break-words">{name}</h1>
            {rushee.profiles?.preferred_name && <p className="mt-0.5 text-sm">Goes by {rushee.profiles.preferred_name}</p>}
            {rushee.profiles?.pronouns && <p className="mt-0.5 text-sm text-muted">{rushee.profiles.pronouns}</p>}
            <p className="mt-2 text-sm">{rushee.year}</p>
            <p className="text-sm text-muted">{rushee.major}</p>
            {status && pipeline && (
              <Badge tone={status.tone} dot className="mt-3">
                {status.label}
                {pipeline.internal_status === "cut" && pipeline.cut_after_round && ` after Round ${pipeline.cut_after_round}`}
              </Badge>
            )}
          </div>
        </div>

        {photos.length > 1 && (
          <Section title="Photos" count={photos.length}>
            <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {photos.map((p) => (
                <li key={p.path} className="w-36 shrink-0">
                  <PhotoTile src={urls.get(p.path)} name={`${name}, ${p.label}`} />
                  <p className="mt-1.5 truncate text-xs text-muted">{p.label}</p>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Attendance and votes">
          <List>
            {active.events.filter((e) => e.round_number <= 4).map((e) => {
              const c = checkInOf.get(e.id);
              const started = e.starts_at && new Date(e.starts_at) <= active.now;
              const total = totals.get(e.id);
              return (
                <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className={cx("flex size-7 shrink-0 items-center justify-center rounded-full", c ? "bg-success-soft text-success" : "bg-surface-2 text-subtle")}>
                    {c ? <Check className="size-4" strokeWidth={3} aria-hidden /> : <Minus className="size-4" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{e.name}</p>
                    <p className="tabular text-xs text-muted">
                      {c
                        ? `Checked in ${formatDateTime(c.created_at)}${c.method === "manual" ? ", at the door" : ""}`
                        : started ? "Not checked in" : formatEventWhen(e.starts_at, e.ends_at, active.now)}
                    </p>
                  </div>
                  {typeof total === "number" && (
                    <p className="tabular shrink-0 text-right text-lg leading-none font-semibold">
                      {total}
                      <span className="mt-1 block text-xs font-normal text-muted">{total === 1 ? "vote" : "votes"}</span>
                    </p>
                  )}
                  {e.voting_state === "open" && <span className="shrink-0 text-xs text-muted">Voting open</span>}
                  {admin && c && e.voting_state !== "closed" && <UndoCheckIn eventId={e.id} rusheeId={rushee.id} name={name} voting={e.voting_enabled} />}
                </li>
              );
            })}
          </List>
          <p className="mt-2 text-xs text-muted">Vote totals show after a round closes.</p>
        </Section>

        {(application || (pipeline?.current_round ?? 0) >= 4) && (
          <Section title="Application">
            {application ? (
              <Card data-application>
                <p className="tabular text-xs text-muted">
                  Submitted {formatDateTime(application.submitted_at!)}
                  {application.status === "reopened" && ". Reopened, so it may still change."}
                </p>
                {application.application_files.map((f) => <FileLink key={f.id} file={f} label="Resume" className="mt-3" />)}
                <dl className="mt-4 space-y-4">
                  {(questions ?? []).map((q) => (
                    <div key={q.id}>
                      <dt className="text-sm font-medium">{q.prompt}</dt>
                      <dd className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap text-muted">{(application.answers as Answers)[q.id] || "No answer"}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ) : (
              <p className="text-sm text-muted">Not submitted yet.</p>
            )}
          </Section>
        )}

        <Section title="Comments" count={comments.length}>
          <div className="space-y-4">
            <NewComment rusheeId={rushee.id} />
            <CommentList comments={comments} rusheeId={rushee.id} admin={admin} />
          </div>
        </Section>

        <Section title="Contact">
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
              <dt className="text-muted">Phone</dt>
              <dd className="tabular text-right font-medium">{rushee.profiles?.phone ?? "None"}</dd>
              <dt className="text-muted">Email</dt>
              <dd className="text-right font-medium break-all">{rushee.profiles?.email}</dd>
              <dt className="text-muted">Registered</dt>
              <dd className="tabular text-right font-medium">{formatDateTime(rushee.created_at)}</dd>
            </dl>
          </Card>
        </Section>
      </Page>
    </>
  );
}

import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Clock, MapPin } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, Card, List, Loading, Meter, Page, Section, TextLink, cx, focusRing } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { CUTS, emailCounts, getCut, parseCut } from "@/lib/data/cuts";
import { getActiveCycle } from "@/lib/data/cycle";
import { applicationUpdate, emailIsLocal, emailProblem } from "@/lib/email/transport";
import { RELEASED, type ReleasedStatus } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatEventWhen } from "@/lib/time";
import { ReleaseButton, RetryButton } from "./controls";

// Emails keep going out after the release answers. 200 take about a minute.
export const maxDuration = 300;

export default function ReleasePage(props: PageProps<"/admin/cuts/[cut]/release">) {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide"><Loading rows={5} /></Page></>}>
      <Release params={props.params} />
    </Suspense>
  );
}

async function Release({ params }: { params: PageProps<"/admin/cuts/[cut]/release">["params"] }) {
  await requireAdmin();
  const n = parseCut((await params).cut);
  if (!n) notFound();
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);
  const cut = active && (await getCut(supabase, active.cycle.id, n));
  if (!active || !cut) redirect("/admin/rounds");

  const yesStatus: ReleasedStatus = n === 1 ? "invited_next_round" : "application_open";
  const [{ data: templates }, { data: rushees }] = await Promise.all([
    supabase.from("status_templates").select("status, title, body").eq("cycle_id", active.cycle.id).in("status", [yesStatus, "not_moving_forward"]),
    supabase.from("rushees").select("id, profiles(full_name)").eq("cycle_id", active.cycle.id),
  ]);
  const nameOf = new Map((rushees ?? []).map((r) => [r.id, r.profiles?.full_name ?? "Unknown"]));
  const names = (advance: boolean) => cut.cut_decisions.filter((d) => d.advance === advance).map((d) => nameOf.get(d.rushee_id) ?? "Unknown").sort((a, b) => a.localeCompare(b));
  const groups = [
    { key: "in", heading: "Moving on", status: yesStatus, people: names(true) },
    { key: "out", heading: "Not moving on", status: "not_moving_forward" as const, people: names(false) },
  ];
  const next = active.events.find((e) => e.round_number === CUTS[n].next);
  const missing = [!next?.starts_at && "a time", !next?.location && "a place"].filter(Boolean).join(" and ");
  const email = applicationUpdate();
  const count = cut.cut_decisions.length;

  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide">
        <TextLink href="/admin/rounds" className="mb-3 inline-flex h-11 items-center gap-1.5 text-sm text-muted">
          <ArrowLeft className="size-4" aria-hidden /> Rounds
        </TextLink>
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight">Release Cut {n}</h1>
            <p className="mt-1 text-sm text-muted">
              {cut.released_at ? `Released ${formatDateTime(cut.released_at)}.` : "Check what each group will see. Nothing has been released yet."}
            </p>
          </div>
          {cut.released_at ? <Badge tone="success">Released</Badge> : <Badge tone="gold" dot>Not released</Badge>}
        </div>

        {cut.released_at && <EmailStatus cutId={cut.id} nameOf={nameOf} />}

        {!cut.released_at && missing && (
          <p role="alert" className="mb-5 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
            {next?.name ?? "The next event"} has no {missing.replace("a ", "").replace(" and a ", " or ")} yet, so people moving on will not see {missing}. Add it on the Cycle screen first.
          </p>
        )}

        {!cut.released_at && n === 2 && !active.cycle.application_deadline && (
          <p role="alert" className="mb-5 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
            This release opens the application, and it has no deadline yet. Set one on the Cycle screen, and check the questions there too.
          </p>
        )}

        {groups.map((g) => {
          const t = templates?.find((x) => x.status === g.status);
          return (
            <Section key={g.key} title={g.heading} count={g.people.length}>
              <Card data-preview={g.key}>
                <p className="text-xs font-medium text-muted">{cut.released_at ? "Their portal shows" : "Their portal will show"}</p>
                <div className="mt-2 rounded-xl border border-border bg-background p-4">
                  <Badge tone={RELEASED[g.status].tone} dot>{RELEASED[g.status].label}</Badge>
                  <p className="mt-2 text-lg font-semibold tracking-tight">{t?.title}</p>
                  <p className="mt-1 text-sm text-muted">{t?.body}</p>
                  {g.key === "in" && next && (
                    <div className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
                      <p className="font-medium">{next.name}</p>
                      <p className="flex items-center gap-2 text-muted"><Clock className="size-4 shrink-0" aria-hidden />{formatEventWhen(next.starts_at, next.ends_at, active.now)}</p>
                      <p className="flex items-center gap-2 text-muted"><MapPin className="size-4 shrink-0" aria-hidden />{next.location ?? "Place to be set"}</p>
                    </div>
                  )}
                  {g.key === "in" && n === 2 && (
                    <div className="mt-3 border-t border-border pt-3 text-sm">
                      <p className="font-medium">Your application is open</p>
                      <p className="text-muted">{active.cycle.application_deadline ? `Due ${formatDateTime(active.cycle.application_deadline)}` : "No deadline set yet"}</p>
                    </div>
                  )}
                  {g.key === "out" && <p className="mt-3 border-t border-border pt-3 text-sm text-muted">No next event, check-in or application.</p>}
                </div>
                <details className="mt-3">
                  <summary className={cx("flex min-h-11 cursor-pointer items-center text-sm font-medium text-accent", focusRing)}>See all {g.people.length} names</summary>
                  <ul className="columns-2 gap-4 text-sm sm:columns-3">
                    {g.people.map((name, i) => <li key={i} className="break-words py-0.5">{name}</li>)}
                  </ul>
                </details>
              </Card>
            </Section>
          );
        })}

        <Section title="Email">
          <Card>
            <p className="text-sm text-muted">All {count} people get this same email. It does not say or hint at the result.</p>
            <div className="mt-3 rounded-xl border border-border bg-background p-4 text-sm">
              <p className="font-semibold">{email.subject}</p>
              <p className="mt-2 whitespace-pre-line break-words text-muted">{email.text.trim()}</p>
            </div>
            <EmailNote isTest={active.cycle.is_test} />
          </Card>
        </Section>

        {!cut.released_at && <ReleaseButton cut={n} revision={cut.revision} count={count} />}
      </Page>
    </>
  );
}

function EmailNote({ isTest }: { isTest: boolean }) {
  if (isTest && !emailIsLocal()) return <p className="mt-3 text-sm text-muted">This is a test cycle, so no emails are sent.</p>;
  const problem = emailProblem();
  if (problem) return <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">Email is not set up here: {problem}. A release would still update portals, and you can send the emails later.</p>;
  return emailIsLocal() ? <p className="mt-3 text-sm text-muted">On this computer emails go to Mailpit, not to real inboxes.</p> : null;
}

async function EmailStatus({ cutId, nameOf }: { cutId: string; nameOf: Map<string, string> }) {
  const supabase = await createClient();
  const emails = await emailCounts(supabase, cutId);
  if (emails.length === 0) return null;
  const n = (s: string) => emails.filter((e) => e.status === s).length;
  const now = new Date().getTime();
  const age = (t: string | null) => (t ? now - new Date(t).getTime() : Infinity);
  // Still going: something changed in the last half minute.
  const waiting = n("queued") + n("sending");
  const going = waiting > 0 && emails.some((e) => age(e.updated_at) < 30_000);
  const problems = emails.filter((e) => e.status === "failed" || (e.status === "sending" && age(e.claimed_at) > 5 * 60_000));
  // The mail provider forgets an email after a day. Sending it again then could deliver it twice.
  const tooLate = problems.filter((e) => age(e.unsure_since) > 23 * 3_600_000 && e.unsure_since);
  const canSend = problems.length - tooLate.length + (going ? 0 : n("queued"));
  const skipped = n("skipped");

  return (
    <Section title="Emails">
      {going && <LiveRefresh seconds={3} />}
      <Card data-emails>
        {skipped === emails.length ? (
          <p className="text-sm text-muted">This is a test cycle, so no emails were sent.</p>
        ) : (
          <>
            <p className="tabular text-sm"><span className="text-xl font-semibold">{n("sent")}</span> of {emails.length} sent{going && ". Sending the rest now."}</p>
            <Meter value={n("sent")} max={emails.length} className="mt-2" />
          </>
        )}
        {!going && waiting > 0 && <p className="mt-3 text-sm">{waiting} not sent yet.</p>}
        {problems.length > 0 && (
          <>
            <p className="mt-4 text-sm font-semibold text-danger">{problems.length} could not be sent</p>
            <p className="mt-1 text-sm text-muted">The release still stands. Their portals already show the update.</p>
            <List className="mt-2 max-h-80 overflow-y-auto">
              {problems.map((e) => (
                <li key={e.id} className="px-4 py-2.5">
                  <p className="text-sm font-medium break-words">{nameOf.get(e.rushee_id) ?? "Unknown"}</p>
                  <p className="text-xs text-muted break-words">{e.to_email} · {e.error ?? "Stopped partway"}{tooLate.includes(e) && ". This one may have arrived, so it is not sent again. Contact them yourself."}</p>
                </li>
              ))}
            </List>
          </>
        )}
        {canSend > 0 && <RetryButton cutId={cutId} count={canSend} />}
      </Card>
    </Section>
  );
}

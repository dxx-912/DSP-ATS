import { Suspense } from "react";
import { Vote as VoteIcon } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, ButtonLink, Card, EmptyState, Loading, Meter, Page, cx, focusRing } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { VOTING } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";
import { formatEventWhen } from "@/lib/time";
import { Exceptions, VotingButtons } from "./controls";

export default function RoundsPage() {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="Rounds"><Loading rows={4} /></Page></>}>
      <Rounds />
    </Suspense>
  );
}

async function Rounds() {
  await requireAdmin();
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);
  if (!active) {
    return (
      <>
        <MemberHeader isAdmin />
        <Page size="wide" title="Rounds">
          <EmptyState icon={<VoteIcon className="size-5" aria-hidden />} title="No active cycle" action={<ButtonLink href="/admin/cycle">Set up a cycle</ButtonLink>} />
        </Page>
      </>
    );
  }

  const { cycle, now } = active;
  const events = active.events.filter((e) => e.voting_enabled);
  const open = events.find((e) => e.voting_state === "open");
  // Exceptions matter for the round that is open, or the next one to open.
  const current = open ?? events.find((e) => e.voting_state === "not_started");
  const [counts, { data: rushees }, { data: checkIns }] = await Promise.all([
    Promise.all(
      events.map((e) => supabase.rpc("event_participation", { p_event_id: e.id }).then((r) => [e.id, r.data?.[0] ?? { voters: 0, members: 0 }] as const)),
    ).then((pairs) => new Map(pairs)),
    supabase.from("rushees").select("id, profiles(full_name), rushee_pipeline(internal_status, votable_overrides)").eq("cycle_id", cycle.id),
    current ? supabase.from("check_ins").select("rushee_id").eq("event_id", current.id) : Promise.resolve({ data: [] }),
  ]);
  const here = new Set((checkIns ?? []).map((c) => c.rushee_id));
  const people = (rushees ?? [])
    .filter((r) => r.rushee_pipeline?.internal_status !== "cut")
    .map((r) => ({ id: r.id, name: r.profiles?.full_name ?? "Unknown", excepted: Boolean(current && r.rushee_pipeline?.votable_overrides.includes(current.id)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const picked = people.filter((p) => p.excepted);

  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide" title="Rounds" description={`${cycle.name}. Open and close voting, then make the cut and release it.`}>
        {open && <LiveRefresh />}
        {events.map((e) => {
          const n = counts.get(e.id)!;
          return (
            <Card key={e.id} className="mb-4" data-round={e.round_number}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold tracking-tight">{e.name}</h2>
                  <p className="text-sm text-muted">Round {e.round_number} · {formatEventWhen(e.starts_at, e.ends_at, now)}</p>
                </div>
                <Badge tone={VOTING[e.voting_state].tone} dot={e.voting_state === "open"}>{VOTING[e.voting_state].label}</Badge>
              </div>
              {e.voting_state !== "not_started" && (
                <div className="mt-4">
                  <p className="tabular text-sm"><span className="text-xl font-semibold">{n.voters}</span> of {n.members} actives have voted</p>
                  <Meter value={n.voters} max={n.members} className="mt-2" />
                  {e.voting_state === "open" && <p className="mt-2 text-xs text-muted">Totals stay hidden from everyone until you close this round.</p>}
                </div>
              )}
              <div className="mt-4">
                {e.voting_state === "closed" ? (
                  <ButtonLink variant="secondary" href={`/vote?round=${e.round_number}`}>See totals</ButtonLink>
                ) : (
                  <VotingButtons eventId={e.id} name={e.name} open={e.voting_state === "open"} />
                )}
              </div>
              {e.id === current?.id && (
                <details className="mt-4 border-t border-border pt-3">
                  <summary className={cx("flex min-h-11 cursor-pointer items-center text-sm font-medium text-accent", focusRing)}>
                    Exceptions{picked.length > 0 && ` (${picked.length})`}
                  </summary>
                  <p className="mb-3 text-sm text-muted">Let someone receive votes without checking in to {e.name}.</p>
                  <Exceptions eventId={e.id} picked={picked} others={people.filter((p) => !p.excepted && !here.has(p.id))} />
                </details>
              )}
            </Card>
          );
        })}
        {events.length === 0 && <EmptyState title="No round in this cycle has voting" />}
      </Page>
    </>
  );
}

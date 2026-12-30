import { Suspense } from "react";
import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { Badge, Card, EmptyState, List, Loading, Page, Section, cx, focusRing, type Tone } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { EVENT_COLUMNS, isLive, type CycleEvent } from "@/lib/data/cycle";
import { RELEASED, VOTING, type ReleasedStatus } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";
import { formatEventWhen, toLocalInput } from "@/lib/time";
import { AddQuestion, CreateCycleForm, CycleSettingsForm, CycleStatusButton, DeadlineForm, EventEditor, QuestionEditor, TemplateEditor } from "./forms";

export default function CycleSetupPage(props: PageProps<"/admin/cycle">) {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="Cycle setup"><Loading rows={5} /></Page></>}>
      <CycleSetup searchParams={props.searchParams} />
    </Suspense>
  );
}

const CYCLE_TONE: Record<string, Tone> = { active: "success", draft: "warning", closed: "neutral" };
const CYCLE_LABEL: Record<string, string> = { active: "Active", draft: "Draft", closed: "Closed" };
const STATUS_ORDER: ReleasedStatus[] = [
  "registered",
  "invited_next_round",
  "not_moving_forward",
  "application_open",
  "interview_booked",
  "final_decision",
];

async function CycleSetup({ searchParams }: { searchParams: PageProps<"/admin/cycle">["searchParams"] }) {
  await requireAdmin();
  const { id } = await searchParams;
  const supabase = await createClient();
  // Test cycles live on their own page. In admin view of one, this screen is that cycle only,
  // so you can open and close its registration and change its events like a real one.
  const { data: ctx } = await supabase.rpc("my_test_context");
  const focus = ctx?.find((c) => c.mode === "admin_focus")?.cycle_id;
  const { data: cycles } = focus
    ? await supabase.from("cycles").select("*").eq("id", focus)
    : await supabase.from("cycles").select("*").eq("is_test", false).order("created_at", { ascending: false });
  const list = cycles ?? [];
  const selected = list.find((c) => c.id === id) ?? list.find((c) => c.status === "active") ?? list[0];

  if (!selected) {
    return (
      <>
        <MemberHeader isAdmin />
        <Page size="wide" title="Cycle setup">
          <EmptyState icon={<CalendarPlus className="size-5" aria-hidden />} title="Create your first cycle">
            <div className="mt-4 text-left"><CreateCycleForm /></div>
          </EmptyState>
        </Page>
      </>
    );
  }

  const [{ data: events }, { data: templates }, { data: questions }, { count: submitted }] = await Promise.all([
    supabase.from("events").select(EVENT_COLUMNS).eq("cycle_id", selected.id).order("round_number"),
    supabase.from("status_templates").select("*").eq("cycle_id", selected.id),
    supabase.from("application_questions").select("id, prompt, char_limit, sort_order").eq("cycle_id", selected.id).order("sort_order").order("created_at").order("id"),
    supabase.from("applications").select("id, rushees!inner(cycle_id)", { count: "exact", head: true }).eq("rushees.cycle_id", selected.id).not("submitted_at", "is", null),
  ]);
  const hasActive = list.some((c) => c.status === "active");
  const simulated = selected.is_test ? (selected.test_config as { now?: string } | null)?.now : undefined;
  const now = simulated ? new Date(simulated) : new Date();

  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide" title="Cycle setup" description="Events, registration and what rushees see in their portal.">
        {list.length > 1 && (
          <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4">
            {list.map((c) => (
              <Link
                key={c.id}
                href={`/admin/cycle?id=${c.id}`}
                aria-current={c.id === selected.id ? "page" : undefined}
                className={cx(
                  "flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors",
                  c.id === selected.id ? "border-primary bg-accent-soft text-accent" : "border-border-strong bg-surface text-muted hover:text-foreground",
                  focusRing,
                )}
              >
                {c.name}
                <span className={cx("size-1.5 rounded-full", c.status === "active" ? "bg-success" : c.status === "draft" ? "bg-warning" : "bg-subtle")} />
              </Link>
            ))}
          </div>
        )}

        <Card className="mb-7 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight">{selected.name}</h2>
              <Badge tone={CYCLE_TONE[selected.status]} dot>{CYCLE_LABEL[selected.status]}</Badge>
            </div>
            <p className="mt-0.5 text-sm text-muted">
              {selected.status === "active"
                ? selected.registration_open ? "Live. Registration is open." : "Live. Registration is closed."
                : selected.status === "draft"
                  ? hasActive ? "Draft. Close the active cycle before activating this one." : "Draft. Not visible to anyone but admins."
                  : "Closed. Only admins can see it."}
            </p>
          </div>
          {!selected.is_test && selected.status === "draft" && !hasActive && <CycleStatusButton id={selected.id} to="active" label="Activate" />}
          {!selected.is_test && selected.status === "active" && <CycleStatusButton id={selected.id} to="closed" label="Close cycle" />}
        </Card>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <Section title="Settings">
              <Card>
                <CycleSettingsForm id={selected.id} name={selected.name} registrationOpen={selected.registration_open} />
              </Card>
            </Section>
            {selected.is_test ? (
              <p className="mb-7 text-sm text-muted">You are in admin view of a test cycle. Exit testing to set up real cycles.</p>
            ) : (
              <Section title="New cycle">
                <Card>
                  <CreateCycleForm />
                </Card>
              </Section>
            )}
          </div>
          <div>
            <Section title="Events" count={events?.length ?? 0}>
              <List>
                {((events ?? []) as CycleEvent[]).map((e) => {
                  const live = isLive(e, now);
                  return (
                    <li key={e.id}>
                      <EventEditor
                        event={{
                          id: e.id,
                          round_number: e.round_number,
                          name: e.name,
                          location: e.location ?? "",
                          starts_at: toLocalInput(e.starts_at),
                          ends_at: toLocalInput(e.ends_at),
                          voting_enabled: e.voting_enabled,
                          vote_budget: e.vote_budget,
                          budget_locked: e.voting_state !== "not_started",
                          summary: `${formatEventWhen(e.starts_at, e.ends_at, now)}${e.location ? ` · ${e.location}` : ""}`,
                          badge: live
                            ? { label: "Live", tone: "gold" }
                            : e.voting_enabled
                              ? { label: e.voting_state === "not_started" ? `${e.vote_budget} votes` : VOTING[e.voting_state].label, tone: VOTING[e.voting_state].tone }
                              : null,
                        }}
                      />
                    </li>
                  );
                })}
              </List>
            </Section>
            <Section title="Application" count={questions?.length ?? 0}>
              <Card className="mb-3">
                <DeadlineForm id={selected.id} deadline={toLocalInput(selected.application_deadline)} />
              </Card>
              <List>
                {(questions ?? []).map((q, i) =>
                  submitted ? (
                    <li key={q.id} className="flex gap-3 px-4 py-3 text-sm">
                      <span className="tabular w-5 shrink-0 text-muted">{i + 1}</span>
                      <span className="min-w-0 break-words">{q.prompt}</span>
                    </li>
                  ) : (
                    <li key={q.id}><QuestionEditor q={q} number={i + 1} /></li>
                  ),
                )}
                {!submitted && <li><AddQuestion cycleId={selected.id} next={Math.min(99, Math.max(0, ...(questions ?? []).map((q) => q.sort_order)) + 1)} /></li>}
              </List>
              <p className="mt-2 text-xs text-muted">
                {submitted ? "Locked, because someone has submitted an application." : "Every question is required, along with a resume and a transcript. Questions lock when the first application is submitted."}
              </p>
            </Section>
            <Section title="Status messages">
              <List>
                {STATUS_ORDER.map((s) => {
                  const t = templates?.find((x) => x.status === s);
                  if (!t) return null;
                  return (
                    <li key={t.id}>
                      <TemplateEditor id={t.id} label={RELEASED[s].label} tone={RELEASED[s].tone} title={t.title} body={t.body} />
                    </li>
                  );
                })}
              </List>
            </Section>
          </div>
        </div>
      </Page>
    </>
  );
}

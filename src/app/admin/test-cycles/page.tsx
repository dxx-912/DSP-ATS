import { Suspense } from "react";
import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { TestViewSwitch } from "@/components/test-view-switch";
import { Avatar, Badge, Card, EmptyState, List, Loading, Page, Section, Stat, buttonClass, cx, focusRing, type Tone } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { EVENT_COLUMNS, type CycleEvent } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";
import { FIXED_PERSONAS, STAGE_INFO, readConfig, type PersonaKind } from "@/lib/test-cycles/config";
import { DAY_PARTS, PACE_LABEL, PATH_LABEL, SEAT_LABEL, type DayPart, type Pace, type RunStatus, type RusheePath, type Seat } from "@/lib/test-rush/config";
import { DayButtons } from "@/components/test-rush-day-buttons";
import { testRushEnabled } from "@/lib/test-rush/server";
import { formatDateTime } from "@/lib/time";
import { exitTesting } from "./actions";
import { CreateTestCycleForm, CycleControls, ViewAsButton } from "./controls";
import { StartRushForm, StopRunButton } from "./rush-controls";

// Creating a large test cycle makes hundreds of accounts. Give the action room.
export const maxDuration = 300;

export default function TestCyclesPage(props: PageProps<"/admin/test-cycles">) {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="Test cycles"><Loading rows={5} /></Page></>}>
      <TestCycles searchParams={props.searchParams} />
    </Suspense>
  );
}

type PersonaRow = {
  user_id: string;
  kind: PersonaKind;
  persona_key: string | null;
  label: string | null;
  sort: number;
  profiles: {
    full_name: string | null;
    preferred_name: string | null;
    email: string;
    members: { status: string; is_new_initiate: boolean } | null;
    rushees: {
      id: string;
      rushee_pipeline: { current_round: number; internal_status: string } | null;
      rushee_releases: { released_status: string } | null;
    }[];
  } | null;
};

const KIND_LABEL: Record<PersonaKind, string> = { rushee: "Rushee", active: "Active", pending: "Pending", new_user: "New user" };
const KIND_TONE: Record<PersonaKind, Tone> = { rushee: "gold", active: "purple", pending: "warning", new_user: "neutral" };

function personaStatus(p: PersonaRow): { label: string; tone: Tone } | null {
  const pipeline = p.profiles?.rushees?.[0]?.rushee_pipeline;
  if (pipeline) {
    if (pipeline.internal_status === "cut") return { label: "Cut", tone: "neutral" };
    return { label: `Round ${pipeline.current_round}`, tone: "success" };
  }
  if (p.kind === "active") return p.profiles?.members?.is_new_initiate ? { label: "NIB", tone: "info" } : null;
  if (p.kind === "new_user") return { label: "No role yet", tone: "neutral" };
  return null;
}

function PersonaItem({ p }: { p: PersonaRow }) {
  const name = p.profiles?.preferred_name || p.profiles?.full_name || p.profiles?.email.split("@")[0] || "Persona";
  const status = personaStatus(p);
  // Outside the fixed scenarios, an active's label is their e-board position.
  const position = p.kind === "active" && !p.persona_key ? p.label : null;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Avatar name={name} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-sm font-medium">{name}</span>
          <Badge tone={KIND_TONE[p.kind]}>{KIND_LABEL[p.kind]}</Badge>
          {position && <Badge tone="gold">{position}</Badge>}
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
        </div>
        {p.label && !position && <p className="mt-0.5 truncate text-xs text-muted">{p.label}</p>}
      </div>
      <ViewAsButton userId={p.user_id} name={name} />
    </li>
  );
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

// A whole rush played by bots, with one seat for you. Local Supabase only.
async function TestRush({ supabase }: { supabase: Supabase }) {
  if (!testRushEnabled()) return null;
  const [{ data: runner }, { data: runs }] = await Promise.all([
    supabase.rpc("test_rush_runner"),
    supabase.from("test_runs").select("*").order("created_at", { ascending: false }).limit(1),
  ]);
  const r = runner?.[0];
  const listening = Boolean(r?.listening);
  const run = runs?.[0];
  const live = run && ["requested", "starting", "running", "checking"].includes(run.status);

  return (
    <Section title="Test rush">
      <p className="mb-2 text-sm text-muted">
        A whole rush with bots in every other seat. Take your seat with the view buttons above once the run has its cycle.
        {listening ? <> The runner is listening. Use the app at <span className="font-medium text-foreground">{r!.app_url}</span>.</> : <> Start the runner first with <code className="rounded bg-surface-2 px-1">pnpm test-rush</code>.</>}
      </p>
      {run && (
        <Card className="mb-3" data-test-run={run.status}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">
                  {run.mode === "days"
                    ? `Day by day · Day ${run.day_index + 1}${run.days_total ? ` of ${run.days_total}` : ""}${run.day_label ? ` · ${run.day_label}` : ""}`
                    : `${SEAT_LABEL[run.seat as Seat]} seat${run.empty_seat ? ", left empty" : ""}`}
                </span>
                <Badge tone={run.status === "passed" ? "success" : run.status === "failed" || run.status === "error" ? "danger" : live ? "gold" : "neutral"} dot pulse={Boolean(live)}>{run.status}</Badge>
              </div>
              <p className="mt-0.5 text-sm text-muted">
                {run.mode === "days"
                  ? <>Today: {run.day_seat ? `${SEAT_LABEL[run.day_seat as Seat]} seat, locked` : "pick a seat with the view buttons below"}{run.day_state === "running" && run.day_part ? `, ${DAY_PARTS[run.day_part as DayPart]}` : run.day_state === "done" ? ", played" : ""}. As a rushee: {PATH_LABEL[run.path as RusheePath]}. </>
                  : <>{run.seat === "rushee" ? `${PATH_LABEL[run.path as RusheePath]}. ` : ""}{PACE_LABEL[run.pace as Pace]}. </>}
                {run.rushees} rushees, {run.actives} actives, seed {run.seed}.
              </p>
              {run.mode === "days" && live && run.cut_due && <p className="mt-1 text-sm font-medium text-warning">{run.cut_due}</p>}
              {run.mode === "days" && live && run.todo && <p className="mt-1 text-sm"><span className="font-semibold">Your turn:</span> {run.todo}</p>}
              <p className="mt-1 text-sm">{run.stage ? `${run.stage}: ` : ""}{run.result_summary ?? run.happening}</p>
              <p className="tabular mt-0.5 text-xs text-subtle">Started {formatDateTime(run.created_at)}{run.finished_at ? `, finished ${formatDateTime(run.finished_at)}. Report in docs/test-rush-report.md` : ""}</p>
            </div>
            {live && run.mode !== "days" && <StopRunButton runId={run.id} />}
          </div>
          {live && run.mode === "days" && run.status !== "requested" && (
            <DayButtons className="mt-3" run={run as unknown as RunStatus} />
          )}
        </Card>
      )}
      {!live && <Card><StartRushForm /></Card>}
    </Section>
  );
}

async function TestCycles({ searchParams }: { searchParams: PageProps<"/admin/test-cycles">["searchParams"] }) {
  await requireAdmin();
  const { id } = await searchParams;
  const supabase = await createClient();

  const [{ data: cycles }, { data: ctx }] = await Promise.all([
    supabase.from("cycles").select("id, name, status, test_config, created_at").eq("is_test", true).order("created_at", { ascending: false }),
    supabase.rpc("my_test_context"),
  ]);
  const list = cycles ?? [];
  const selected = list.find((c) => c.id === id) ?? list[0];
  const focus = ctx?.find((c) => c.mode === "admin_focus");
  const focusId = focus?.cycle_id ?? null;
  const suggestedName = `Test ${list.length + 1}`;

  const header = <MemberHeader isAdmin />;
  const description = "Fake rush cycles to try every screen as a rushee, an active or an admin. Real users never see them.";

  if (!selected) {
    return (
      <>
        {header}
        <Page size="wide" title="Test cycles" description={description}>
          <TestRush supabase={supabase} />
          <EmptyState icon={<FlaskConical className="size-5" aria-hidden />} title="No test cycles yet">
            Create one with fake rushees and the real list of actives, starting at any point in rush.
          </EmptyState>
          <Section title="New test cycle" className="mt-7">
            <Card><CreateTestCycleForm suggestedName={suggestedName} /></Card>
          </Section>
        </Page>
      </>
    );
  }

  const config = readConfig(selected.test_config);
  // A day by day run on this cycle locks the seat for the day.
  const { data: dayRun } = await supabase.from("test_runs").select("mode, status, day_seat").eq("cycle_id", selected.id).maybeSingle();
  const dayLock = dayRun?.mode === "days" && ["starting", "running"].includes(dayRun.status) ? (dayRun.day_seat as Seat | null) : null;
  const isRun = Boolean((selected.test_config as { run?: string } | null)?.run);
  const stage = STAGE_INFO[config.stage];

  const [{ data: personaData }, { data: eventData }] = await Promise.all([
    supabase
      .from("test_personas")
      .select(
        "user_id, kind, persona_key, label, sort, profiles(full_name, preferred_name, email, members(status, is_new_initiate), rushees(id, rushee_pipeline(current_round, internal_status), rushee_releases(released_status)))",
      )
      .eq("cycle_id", selected.id)
      .not("user_id", "is", null)
      .order("sort"),
    supabase.from("events").select(EVENT_COLUMNS).eq("cycle_id", selected.id).order("round_number"),
  ]);
  const personas = (personaData ?? []) as unknown as PersonaRow[];
  const events = (eventData ?? []) as CycleEvent[];
  const liveEvent = stage.liveRound ? events.find((e) => e.round_number === stage.liveRound) : undefined;

  const [checkedIn, participation] = liveEvent
    ? await Promise.all([
        supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", liveEvent.id).then((r) => r.count ?? 0),
        supabase.rpc("event_participation", { p_event_id: liveEvent.id }).then((r) => r.data?.[0] ?? null),
      ])
    : [null, null];

  // Test rush seats come first.
  const fixedOrder = new Map(["you-rushee", "you-active", ...FIXED_PERSONAS.map((p) => p.key)].map((k, i) => [k, i]));
  const fixed = personas.filter((p) => p.persona_key && fixedOrder.has(p.persona_key));
  const bulkActives = personas.filter((p) => !p.persona_key && p.kind === "active");
  const bulkRushees = personas.filter((p) => !p.persona_key && p.kind === "rushee");
  const rusheeCount = personas.filter((p) => p.kind === "rushee").length;
  const inPipeline = personas.filter((p) => p.profiles?.rushees?.[0]?.rushee_pipeline?.internal_status === "active").length;
  const activeCount = personas.filter((p) => p.kind === "active").length;

  return (
    <>
      {header}
      <Page size="wide" title="Test cycles" description={description}>
        {focus && (
          <Card className="mb-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 text-sm">
                <span className="font-semibold">You are in {focus.cycle_name}.</span>{" "}
                <span className="text-muted">Every other tab shows this test cycle, not the real one, until you exit.</span>
              </p>
              <form action={exitTesting}>
                <button type="submit" className={buttonClass("primary", "sm", "shrink-0")}>Exit testing</button>
              </form>
            </div>
          </Card>
        )}
        <TestRush supabase={supabase} />
        <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4">
          {list.map((c) => (
            <Link
              key={c.id}
              href={`/admin/test-cycles?id=${c.id}`}
              aria-current={c.id === selected.id ? "page" : undefined}
              className={cx(
                "flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors",
                c.id === selected.id ? "border-primary bg-accent-soft text-accent" : "border-border-strong bg-surface text-muted hover:text-foreground",
                focusRing,
              )}
            >
              {c.name}
              {c.id === focusId && <span className="size-1.5 rounded-full bg-gold" aria-label="Admin view on" />}
            </Link>
          ))}
          <Link
            href="#new"
            className={cx("flex h-9 shrink-0 items-center rounded-full border border-dashed border-border-strong px-3.5 text-sm text-muted hover:text-foreground", focusRing)}
          >
            New
          </Link>
        </div>

        <Section title={`View ${selected.name} as`}>
          <TestViewSwitch cycleId={selected.id} current={focusId === selected.id ? "admin" : null} large locked={dayLock} />
        </Section>

        <Card className="mb-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">{selected.name}</h2>
                <Badge tone={stage.liveRound ? "gold" : "purple"} dot pulse={Boolean(stage.liveRound)}>{stage.label}</Badge>
              </div>
              <p className="mt-0.5 text-sm text-muted">{stage.detail}</p>
              <p className="tabular mt-0.5 text-xs text-subtle">Seed {config.seed}</p>
            </div>
          </div>
          {isRun ? (
            <p className="text-sm text-muted">
              {dayRun?.mode === "days" ? "A day by day test rush runs this cycle. Use Run today and Next day above or on the control bar." : "A test rush runs this cycle. Use the control bar to pause it or step through it."}
              {config.now && <span className="tabular"> The cycle&apos;s clock says {formatDateTime(config.now)}.</span>}
            </p>
          ) : (
            <CycleControls cycleId={selected.id} stage={config.stage} />
          )}
        </Card>

        <div className="mb-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Rushees" value={rusheeCount} sub={`${inPipeline} still in`} />
          <Stat label="Actives" value={activeCount} />
          <Stat label="Checked in tonight" value={liveEvent ? (checkedIn ?? 0) : "None"} tone={liveEvent ? "gold" : undefined} />
          <Stat
            label="Voted tonight"
            value={participation ? `${participation.voters}/${participation.members}` : "None"}
          />
        </div>

        <Section title="Personas" count={fixed.length}>
          <p className="mb-2 text-sm text-muted">
            The same scenarios in every test cycle. View as one to see exactly what they see. Use the buttons in the banner to switch or exit.
          </p>
          <List>
            {fixed
              .sort((a, b) => fixedOrder.get(a.persona_key!)! - fixedOrder.get(b.persona_key!)!)
              .map((p) => <PersonaItem key={p.user_id} p={p} />)}
          </List>
        </Section>

        <Section title="Other actives" count={bulkActives.length}>
          <details>
            <summary className={cx("mb-2 cursor-pointer text-sm text-accent", focusRing)}>Show actives</summary>
            <List>
              {bulkActives.map((p) => <PersonaItem key={p.user_id} p={p} />)}
            </List>
          </details>
        </Section>

        <Section title="Other rushees" count={bulkRushees.length}>
          <details>
            <summary className={cx("mb-2 cursor-pointer text-sm text-accent", focusRing)}>Show generated rushees</summary>
            <List>
              {bulkRushees.map((p) => <PersonaItem key={p.user_id} p={p} />)}
            </List>
          </details>
        </Section>

        <Section title="New test cycle" className="scroll-mt-20">
          <div id="new" />
          <Card><CreateTestCycleForm suggestedName={suggestedName} /></Card>
        </Section>
      </Page>
    </>
  );
}

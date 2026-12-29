import { Suspense } from "react";
import { DoorOpen } from "lucide-react";
import { ManualCheckIn } from "@/components/door/manual-check-in";
import { MemberHeader } from "@/components/header";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, ButtonLink, Card, EmptyState, List, Loading, Page, Section } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";
import { formatEventWhen } from "@/lib/time";
import { DoorActives, OpenButton, OpenEventControls } from "./controls";

export default function CheckInPage() {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="Check-in"><Loading rows={4} /></Page></>}>
      <CheckIn />
    </Suspense>
  );
}

async function CheckIn() {
  await requireAdmin();
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);

  if (!active) {
    return (
      <>
        <MemberHeader isAdmin />
        <Page size="wide" title="Check-in">
          <EmptyState icon={<DoorOpen className="size-5" aria-hidden />} title="No active cycle" action={<ButtonLink href="/admin/cycle">Set up a cycle</ButtonLink>} />
        </Page>
      </>
    );
  }

  const { cycle, now } = active;
  const events = active.events.filter((e) => e.round_number <= 4); // Bid Interviews have no check-in
  const open = events.find((e) => e.checkin_open);
  const [{ data: code }, counts, actives, { data: door }] = await Promise.all([
    open ? supabase.rpc("get_check_in_code", { p_event_id: open.id }) : Promise.resolve({ data: null }),
    Promise.all(
      events.map((e) =>
        supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", e.id).then((r) => [e.id, r.count ?? 0] as const),
      ),
    ).then((pairs) => new Map(pairs)),
    approvedActives(supabase, cycle),
    supabase.from("door_actives").select("member_id").eq("cycle_id", cycle.id),
  ]);
  const onDoor = new Set((door ?? []).map((d) => d.member_id));

  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide" title="Check-in" description={`${cycle.name}. Rushees check in from their portal.`}>
        {open ? (
          <Card className="mb-7 px-4 py-8 text-center">
            <LiveRefresh />
            <Badge tone="success" dot>Check-in is open</Badge>
            <h2 className="mt-3 text-xl font-semibold tracking-tight">{open.name}</h2>
            <p className="mt-5 text-sm text-muted">Show this code at the door</p>
            <p data-checkin-code className="tabular mt-1 text-5xl font-semibold tracking-[0.15em] sm:text-7xl">{code}</p>
            <p className="tabular mt-5 mb-6 text-sm text-muted">{counts.get(open.id) ?? 0} checked in</p>
            <OpenEventControls eventId={open.id} />
          </Card>
        ) : (
          <EmptyState className="mb-7" icon={<DoorOpen className="size-5" aria-hidden />} title="Check-in is closed">
            Open check-in for an event to get its code.
          </EmptyState>
        )}
        {open && (
          <Section title="Check in by name">
            <ManualCheckIn eventId={open.id} canUndo={open.voting_state !== "closed"} voting={open.voting_enabled} />
          </Section>
        )}
        <Section title="Events">
          <List>
            {events.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{e.name}</p>
                  <p className="tabular truncate text-xs text-muted">
                    {formatEventWhen(e.starts_at, e.ends_at, now)} · {counts.get(e.id) ?? 0} checked in
                  </p>
                </div>
                {e.checkin_open ? <Badge tone="success" dot>Open</Badge> : <OpenButton eventId={e.id} />}
              </li>
            ))}
          </List>
          <p className="mt-2 text-xs text-muted">One event at a time. Opening one closes the other.</p>
        </Section>
        <Section title="Door actives" count={onDoor.size}>
          <p className="mb-3 text-sm text-muted">They get a Door tab and can check people in by name. Admins always can.</p>
          <DoorActives picked={actives.filter((a) => onDoor.has(a.id))} others={actives.filter((a) => !onDoor.has(a.id))} />
        </Section>
      </Page>
    </>
  );
}

// Approved actives who belong to this cycle: its personas for a test cycle, real members otherwise.
async function approvedActives(supabase: Awaited<ReturnType<typeof createClient>>, cycle: { id: string; is_test: boolean }) {
  const { data } = await supabase
    .from("members")
    .select("id, profiles!inner(full_name, email, is_test, test_personas(cycle_id))")
    .eq("status", "approved")
    .eq("role", "active")
    .eq("profiles.is_test", cycle.is_test);
  return (data ?? [])
    .filter((m) => !cycle.is_test || [m.profiles.test_personas].flat().some((p) => p?.cycle_id === cycle.id))
    .map((m) => ({ id: m.id, name: m.profiles.full_name || m.profiles.email }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

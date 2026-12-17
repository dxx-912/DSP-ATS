import { Suspense } from "react";
import { DoorOpen } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { Badge, ButtonLink, Card, EmptyState, List, Loading, Page, Section } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";
import { formatEventWhen } from "@/lib/time";
import { LiveRefresh, OpenButton, OpenEventControls } from "./controls";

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

  const { cycle, events, now } = active;
  const open = events.find((e) => e.checkin_open);
  const [{ data: code }, counts] = await Promise.all([
    open ? supabase.rpc("get_check_in_code", { p_event_id: open.id }) : Promise.resolve({ data: null }),
    Promise.all(
      events.map((e) =>
        supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", e.id).then((r) => [e.id, r.count ?? 0] as const),
      ),
    ).then((pairs) => new Map(pairs)),
  ]);

  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide" title="Check-in" description={`${cycle.name}. Rushees enter the code in their portal.`}>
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
      </Page>
    </>
  );
}

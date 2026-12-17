import { Suspense } from "react";
import { redirect } from "next/navigation";
import { DoorOpen } from "lucide-react";
import { LiveRefresh } from "@/app/admin/check-in/controls";
import { ManualCheckIn } from "@/components/door/manual-check-in";
import { MemberHeader } from "@/components/header";
import { EmptyState, Loading, Page } from "@/components/ui";
import { isAdmin, isDoorActive, requireMember } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";

export default function DoorPage() {
  return (
    <Suspense fallback={<><MemberHeader /><Page size="wide" title="Door"><Loading rows={3} /></Page></>}>
      <Door />
    </Suspense>
  );
}

async function Door() {
  const viewer = await requireMember();
  if (isAdmin(viewer)) redirect("/admin/check-in");
  if (!(await isDoorActive())) redirect("/home");
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);
  const open = active?.events.find((e) => e.checkin_open);

  if (!open) {
    return (
      <>
        <MemberHeader door />
        <Page size="wide" title="Door">
          <LiveRefresh />
          <EmptyState icon={<DoorOpen className="size-5" aria-hidden />} title="Check-in is closed">
            An admin opens it when the event starts.
          </EmptyState>
        </Page>
      </>
    );
  }

  const { count } = await supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", open.id);
  return (
    <>
      <MemberHeader door />
      <Page size="wide" title={open.name} description={`${count ?? 0} checked in. Check in anyone whose phone did not work.`}>
        <LiveRefresh />
        <ManualCheckIn eventId={open.id} />
      </Page>
    </>
  );
}

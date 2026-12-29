import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Clock, ShieldOff } from "lucide-react";
import { Header } from "@/components/header";
import { Card, Loading, Page } from "@/components/ui";
import { displayName, requireViewer } from "@/lib/auth/viewer";
import { formatDateTime } from "@/lib/time";

export default function PendingPage() {
  return (
    <>
      <Header />
      <Page>
        <Suspense fallback={<Loading rows={1} />}>
          <Status />
        </Suspense>
      </Page>
    </>
  );
}

async function Status() {
  const viewer = await requireViewer();
  const member = viewer.member;
  if (member?.status === "approved") redirect("/home");
  if (!member) redirect("/welcome");

  const revoked = member.status === "revoked";
  return (
    <Card className="p-6 text-center">
      <span className={`mx-auto flex size-14 items-center justify-center rounded-full ${revoked ? "bg-surface-2 text-muted" : "bg-gold-soft text-gold-ink"}`}>
        {revoked ? <ShieldOff className="size-6" aria-hidden /> : <Clock className="size-6" aria-hidden />}
      </span>
      <h1 className="mt-4 text-xl font-semibold tracking-tight">{revoked ? "No access" : "Waiting for approval"}</h1>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-muted">
        {revoked
          ? "Your member access has been removed. Contact the Rush Chair if this is a mistake."
          : "An admin needs to approve you before you can see rush data. Refresh this page after you are approved."}
      </p>
      {!revoked && (
        <dl className="mx-auto mt-5 max-w-xs space-y-1 rounded-xl bg-surface-2 p-3 text-left text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Name</dt>
            <dd className="truncate font-medium">{displayName(viewer.profile)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Requested</dt>
            <dd className="tabular font-medium">{formatDateTime(member.created_at)}</dd>
          </div>
        </dl>
      )}
    </Card>
  );
}

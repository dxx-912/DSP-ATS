import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { Card, Loading, Muted, Page } from "@/components/ui";
import { requireViewer } from "@/lib/auth/viewer";

export default function PendingPage() {
  return (
    <>
      <Header />
      <Page>
        <Suspense fallback={<Loading />}>
          <Status />
        </Suspense>
      </Page>
    </>
  );
}

async function Status() {
  const viewer = await requireViewer();
  const status = viewer.member?.status;
  if (status === "approved") redirect("/home");
  if (!status) redirect("/welcome");

  if (status === "revoked") {
    return (
      <Card className="space-y-2">
        <h1 className="text-lg font-semibold">No access</h1>
        <Muted>Your member access has been removed. Contact the Rush Chair if this is a mistake.</Muted>
      </Card>
    );
  }

  return (
    <Card className="space-y-2">
      <h1 className="text-lg font-semibold">Waiting for approval</h1>
      <Muted>
        Your request was sent. An admin needs to approve you before you can see rush data. Refresh this page
        after you have been approved.
      </Muted>
    </Card>
  );
}

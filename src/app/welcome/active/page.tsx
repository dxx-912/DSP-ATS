import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { Card, Loading, Muted, Page } from "@/components/ui";
import { requireViewer } from "@/lib/auth/viewer";
import { RequestAccessForm } from "./form";

export default function ActiveRequestPage() {
  return (
    <>
      <Header />
      <Page title="Member access">
        <Suspense fallback={<Loading />}>
          <Content />
        </Suspense>
      </Page>
    </>
  );
}

async function Content() {
  const viewer = await requireViewer();
  if (viewer.member) redirect("/");
  return (
    <>
      <Muted className="mb-4">An admin will check your name and approve you. Until then you will not see any rush data.</Muted>
      <Card>
        <RequestAccessForm defaultName={viewer.profile?.full_name ?? undefined} />
      </Card>
      <Link href="/welcome" className="mt-4 block text-sm text-muted underline">Back</Link>
    </>
  );
}

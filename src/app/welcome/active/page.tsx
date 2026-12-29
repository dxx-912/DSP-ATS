import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Header } from "@/components/header";
import { Card, Loading, Page, TextLink } from "@/components/ui";
import { requireViewer } from "@/lib/auth/viewer";
import { RequestAccessForm } from "./form";

export default function RequestAccessPage() {
  return (
    <>
      <Header />
      <Page title="Request member access" description="For approved chapter members. An admin reviews every request.">
        <Suspense fallback={<Loading rows={1} />}>
          <Content />
        </Suspense>
      </Page>
    </>
  );
}

async function Content() {
  const viewer = await requireViewer();
  if (viewer.member) redirect("/pending");
  if (viewer.rushee) redirect("/portal");

  return (
    <>
      <Card className="p-5">
        <RequestAccessForm defaultName={viewer.profile?.full_name ?? undefined} />
      </Card>
      <TextLink href="/welcome" className="mt-5 inline-flex items-center gap-1.5 text-sm text-muted">
        <ArrowLeft className="size-4" aria-hidden /> Back
      </TextLink>
    </>
  );
}

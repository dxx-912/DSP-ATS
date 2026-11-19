import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { Card, Loading, Muted, Page } from "@/components/ui";
import { requireViewer } from "@/lib/auth/viewer";

export default function WelcomePage() {
  return (
    <>
      <Header />
      <Page title="Welcome">
        <Suspense fallback={<Loading />}>
          <Choice />
        </Suspense>
      </Page>
    </>
  );
}

async function Choice() {
  const viewer = await requireViewer();
  if (viewer.member) redirect("/");

  return (
    <div className="space-y-3">
      <Muted>Signed in as {viewer.email}. Which one are you?</Muted>
      <Link href="/welcome/rushee" className="block">
        <Card className="active:bg-background">
          <p className="font-medium">I&apos;m rushing</p>
          <Muted>Register for rush and follow your status.</Muted>
        </Card>
      </Link>
      <Link href="/welcome/active" className="block">
        <Card className="active:bg-background">
          <p className="font-medium">I&apos;m an active</p>
          <Muted>Request member access. An admin will approve you.</Muted>
        </Card>
      </Link>
    </div>
  );
}

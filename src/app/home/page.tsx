import { Suspense } from "react";
import Link from "next/link";
import { Header } from "@/components/header";
import { Badge, Card, Loading, Muted, Page } from "@/components/ui";
import { displayName, isAdmin, requireMember } from "@/lib/auth/viewer";

export default function HomePage() {
  return (
    <Suspense fallback={<><Header /><Loading /></>}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const viewer = await requireMember();
  const admin = isAdmin(viewer);
  return (
    <>
      <Header isAdmin={admin} />
      <Page>
        <div className="mb-4 flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Hi, {displayName(viewer.profile)}</h1>
          <Badge tone="accent">{admin ? "Admin" : "Active"}</Badge>
        </div>
        <Card className="space-y-2">
          <p className="font-medium">No active rush cycle yet.</p>
          <Muted>The gallery, voting and profiles show up here once an admin sets up a cycle.</Muted>
          {admin && (
            <Link href="/admin/members" className="inline-block text-sm font-medium text-accent underline">
              Review member requests
            </Link>
          )}
        </Card>
      </Page>
    </>
  );
}

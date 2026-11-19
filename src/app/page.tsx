import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { Loading } from "@/components/ui";
import { getViewer } from "@/lib/auth/viewer";
import { tryBootstrapAdmin } from "@/lib/auth/bootstrap";

export default function Root() {
  return (
    <Suspense fallback={<Loading />}>
      <RouteByRole />
    </Suspense>
  );
}

// Sends each user to the screen for their role.
async function RouteByRole(): Promise<ReactNode> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  if (!viewer.member && (await tryBootstrapAdmin(viewer.email))) redirect("/home");

  const status = viewer.member?.status;
  if (status === "approved") redirect("/home");
  if (status === "pending" || status === "revoked") redirect("/pending");
  // Phase 1: a rushee in the active cycle goes to the rushee portal here.
  redirect("/welcome");
}

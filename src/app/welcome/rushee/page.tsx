import Link from "next/link";
import { Header } from "@/components/header";
import { Card, Muted, Page } from "@/components/ui";

// Phase 1 replaces this with registration for the active cycle.
export default function RusheeRegistrationPage() {
  return (
    <>
      <Header />
      <Page title="Rush registration">
        <Card className="space-y-2">
          <p className="font-medium">Registration is not open yet.</p>
          <Muted>Check back when rush starts. You will sign in with the same UCLA email.</Muted>
        </Card>
        <Link href="/welcome" className="mt-4 block text-sm text-muted underline">Back</Link>
      </Page>
    </>
  );
}

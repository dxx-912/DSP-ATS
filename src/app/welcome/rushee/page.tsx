import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ArrowLeft, CalendarClock } from "lucide-react";
import { Header } from "@/components/header";
import { RusheeProfileForm } from "@/components/rushee/profile-form";
import { Card, EmptyState, Loading, Page, TextLink } from "@/components/ui";
import { requireViewer } from "@/lib/auth/viewer";
import { createClient } from "@/lib/supabase/server";
import { registerRushee } from "./actions";

export default function RusheeRegistrationPage() {
  return (
    <>
      <Header />
      <Page>
        <Suspense fallback={<Loading rows={4} />}>
          <Registration />
        </Suspense>
      </Page>
    </>
  );
}

async function Registration() {
  const viewer = await requireViewer();
  if (viewer.rushee) redirect("/portal");
  if (viewer.member) redirect("/");

  const supabase = await createClient();
  const { data } = await supabase.rpc("registration_status");
  const reg = data?.[0];

  if (!reg?.registration_open) {
    return (
      <>
        <EmptyState icon={<CalendarClock className="size-5" aria-hidden />} title="Registration is not open">
          Rushees register before rush starts. If you missed it, contact the Rush Chair.
        </EmptyState>
        <TextLink href="/welcome" className="mt-5 inline-flex items-center gap-1.5 text-sm text-muted">
          <ArrowLeft className="size-4" aria-hidden /> Back
        </TextLink>
      </>
    );
  }

  return (
    <>
      <div className="mb-6">
        <p className="text-sm font-medium text-gold-ink">{reg.cycle_name} rush</p>
        <h1 className="mt-1 font-display text-4xl leading-tight tracking-tight">Nice to meet you.</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Tell us a little about yourself. It takes about a minute. Once rush starts, all you do is check in at each event.
        </p>
      </div>
      <Card className="p-5">
        <RusheeProfileForm
          action={registerRushee}
          email={viewer.email}
          defaults={{
            fullName: viewer.profile?.full_name,
            preferredName: viewer.profile?.preferred_name,
            pronouns: viewer.profile?.pronouns,
            phone: viewer.profile?.phone,
          }}
          submitLabel="Register for rush"
          pendingLabel="Registering..."
          requirePhoto
        />
      </Card>
      <p className="mt-4 text-center text-xs leading-relaxed text-muted">
        Only Delta Sigma Pi members can see your profile and photo.
      </p>
    </>
  );
}

import { Suspense } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import { Header } from "@/components/header";
import { RusheeProfileForm } from "@/components/rushee/profile-form";
import { Card, EmptyState, Loading, Page, TextLink } from "@/components/ui";
import { requireRushee } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { signPhotos } from "@/lib/data/photos";
import { createClient } from "@/lib/supabase/server";
import { updateProfile } from "./actions";

export default function EditProfilePage() {
  return (
    <>
      <Header />
      <Page>
        <TextLink href="/portal" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted">
          <ArrowLeft className="size-4" aria-hidden /> Back to portal
        </TextLink>
        <h1 className="mb-5 font-display text-4xl tracking-tight">Your profile</h1>
        <Suspense fallback={<Loading rows={4} />}>
          <Edit />
        </Suspense>
      </Page>
    </>
  );
}

async function Edit() {
  const viewer = await requireRushee();
  const supabase = await createClient();
  const [active, photos] = await Promise.all([
    getActiveCycle(supabase),
    signPhotos(supabase, [viewer.rushee.registration_photo_path]),
  ]);
  const editOpen = !(active?.events ?? []).some(
    (e) => e.round_number >= 3 && e.starts_at && new Date(e.starts_at) <= (active?.now ?? new Date()),
  );

  if (!editOpen) {
    return (
      <EmptyState icon={<Lock className="size-5" aria-hidden />} title="Profile edits are closed">
        Edits closed when Professional Night started. Contact the Rush Chair if something is wrong.
      </EmptyState>
    );
  }

  return (
    <Card className="p-5">
      <RusheeProfileForm
        action={updateProfile}
        email={viewer.email}
        photoUrl={viewer.rushee.registration_photo_path ? photos.get(viewer.rushee.registration_photo_path) : null}
        defaults={{
          fullName: viewer.profile?.full_name,
          preferredName: viewer.profile?.preferred_name,
          pronouns: viewer.profile?.pronouns,
          phone: viewer.profile?.phone,
          year: viewer.rushee.year,
          major: viewer.rushee.major,
        }}
        submitLabel="Save changes"
        pendingLabel="Saving..."
      />
    </Card>
  );
}

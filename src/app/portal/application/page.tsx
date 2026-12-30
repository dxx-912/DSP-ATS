import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Header } from "@/components/header";
import { FileLink } from "@/components/rushee/file-link";
import { Badge, Card, Loading, Page, TextLink } from "@/components/ui";
import type { Answers } from "@/lib/applications/config";
import { requireRushee } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";
import { ApplicationForm } from "./form";

export default function ApplicationPage() {
  return (
    <>
      <Header />
      <Suspense fallback={<Page><Loading rows={4} /></Page>}>
        <Application />
      </Suspense>
    </>
  );
}

async function Application() {
  const viewer = await requireRushee();
  const supabase = await createClient();
  const [{ data }, active] = await Promise.all([supabase.rpc("my_application"), getActiveCycle(supabase)]);
  const app = data?.[0];
  if (!app || !active) redirect("/portal");

  const [{ data: questions }, { data: files }] = await Promise.all([
    supabase.from("application_questions").select("id, prompt, char_limit").eq("cycle_id", active.cycle.id).order("sort_order").order("created_at").order("id"),
    supabase.from("application_files").select("id, kind, file_name, size_bytes, applications!inner(rushee_id)").eq("applications.rushee_id", viewer.rushee.id).order("kind"),
  ]);
  const answers = app.answers as Answers;
  const submitted = app.status === "submitted";

  return (
    <Page>
      <TextLink href="/portal" className="mb-4 inline-flex h-11 items-center gap-1.5 text-sm text-muted">
        <ArrowLeft className="size-4" aria-hidden /> Your portal
      </TextLink>
      <h1 className="font-display text-4xl leading-none tracking-tight">Your application</h1>
      <p className="tabular mt-3 mb-5 text-[15px] text-muted">
        {submitted
          ? `Submitted ${formatDateTime(app.submitted_at!)}. Contact the Rush Chair if something needs to change.`
          : app.status === "reopened"
            ? "You can make changes. Submit again when you are done."
            : app.editable
              ? app.deadline ? `Submit by ${formatDateTime(app.deadline)}, Pacific time.` : "The deadline will be announced."
              : "The deadline has passed. Contact the Rush Chair if you still want to submit."}
      </p>
      {app.editable ? (
        <ApplicationForm key={viewer.rushee.id} rusheeId={viewer.rushee.id} questions={questions ?? []} stored={answers} files={files ?? []} />
      ) : (
        <div className="space-y-4">
          <Badge tone={submitted ? "success" : "neutral"} dot>{submitted ? "Submitted" : "Not submitted"}</Badge>
          {(questions ?? []).map((q, i) => (
            <Card key={q.id} className="p-5">
              <h2 className="text-sm font-medium">{i + 1}. {q.prompt}</h2>
              <p className="mt-2 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-muted">{answers[q.id]?.trim() || "No answer"}</p>
            </Card>
          ))}
          {(files ?? []).map((f) => <FileLink key={f.id} file={f} />)}
        </div>
      )}
    </Page>
  );
}

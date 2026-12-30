import { Suspense } from "react";
import { FileText } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { FileLink } from "@/components/rushee/file-link";
import { Badge, EmptyState, List, Loading, Muted, Page, Stat, TextLink, type Tone } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";
import { ReopenButton } from "./reopen";

export default function ApplicationsPage() {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="Applications"><Loading rows={6} /></Page></>}>
      <Applications />
    </Suspense>
  );
}

const STATUS: Record<string, { label: string; tone: Tone; order: number }> = {
  none: { label: "Not started", tone: "danger", order: 0 },
  draft: { label: "In progress", tone: "warning", order: 1 },
  reopened: { label: "Reopened", tone: "gold", order: 2 },
  submitted: { label: "Submitted", tone: "success", order: 3 },
};

async function Applications() {
  await requireAdmin();
  const supabase = await createClient();
  const active = await getActiveCycle(supabase);
  const { data, error } = active
    ? await supabase
        .from("rushees")
        .select("id, profiles(full_name), rushee_releases!inner(released_round, released_status), applications(status, submitted_at, application_files(id, kind, file_name, size_bytes))")
        .eq("cycle_id", active.cycle.id)
        .gte("rushee_releases.released_round", 4)
        .neq("rushee_releases.released_status", "not_moving_forward")
    : { data: [], error: null };

  const rows = (data ?? [])
    .map((r) => ({ id: r.id, name: r.profiles?.full_name ?? "Unknown", app: r.applications, status: STATUS[r.applications?.status ?? "none"] }))
    .sort((a, b) => a.status.order - b.status.order || a.name.localeCompare(b.name));
  const count = (s: string) => rows.filter((r) => r.status === STATUS[s]).length;
  const deadline = active?.cycle.application_deadline;
  const past = deadline ? new Date(deadline) <= active.now : false;

  return (
    <>
      <MemberHeader isAdmin />
      <Page
        size="wide"
        title="Applications"
        description={deadline ? `${past ? "Closed" : "Due"} ${formatDateTime(deadline)}` : "No deadline set. Add one on the Cycle screen."}
      >
        {error && <Muted>Could not load applications</Muted>}
        {!error && rows.length === 0 ? (
          <EmptyState icon={<FileText className="size-5" aria-hidden />} title="Applications are not open yet">
            They open when you release Cut 2, for everyone moving on.
          </EmptyState>
        ) : (
          <>
            <div className="mb-5 grid grid-cols-3 gap-3">
              <Stat label="Submitted" value={count("submitted")} sub={`of ${rows.length}`} />
              <Stat label="In progress" value={count("draft") + count("reopened")} />
              <Stat label="Not started" value={count("none")} />
            </div>
            <List>
              {rows.map((r) => {
                const files = r.app?.application_files ?? [];
                const resume = files.find((f) => f.kind === "resume");
                const transcript = files.find((f) => f.kind === "transcript");
                return (
                  <li key={r.id} data-rushee={r.id} className="space-y-3 px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <TextLink href={`/rushees/${r.id}`} className="text-sm break-words">{r.name}</TextLink>
                        {r.app?.submitted_at && <p className="tabular mt-0.5 text-xs text-muted">Submitted {formatDateTime(r.app.submitted_at)}</p>}
                      </div>
                      <Badge tone={r.status.tone} dot>{r.status.label}</Badge>
                    </div>
                    {files.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {resume && <FileLink file={resume} label="Resume" />}
                        {transcript && <FileLink file={transcript} label="Transcript" />}
                      </div>
                    )}
                    {r.app?.status === "submitted" ? (
                      <ReopenButton rusheeId={r.id} name={r.name} label="Reopen" />
                    ) : (
                      past && r.app?.status !== "reopened" && <ReopenButton rusheeId={r.id} name={r.name} label="Allow late submission" />
                    )}
                  </li>
                );
              })}
            </List>
            <p className="mt-3 text-xs text-muted">Every time an admin opens a transcript, it is logged with their name. Actives cannot open them.</p>
          </>
        )}
      </Page>
    </>
  );
}

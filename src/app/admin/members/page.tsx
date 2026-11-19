import { Suspense } from "react";
import { Header } from "@/components/header";
import { Badge, Card, Loading, Muted, Page } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";
import { RowActions } from "./row-actions";

export default function MembersPage() {
  return (
    <Suspense fallback={<><Header isAdmin /><Loading /></>}>
      <Members />
    </Suspense>
  );
}

async function Members() {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  const { data: members, error } = await supabase
    .from("members")
    .select("id, user_id, role, status, is_new_initiate, created_at, profiles(full_name, preferred_name, email)")
    .order("created_at", { ascending: true });

  const groups = {
    pending: (members ?? []).filter((m) => m.status === "pending"),
    approved: (members ?? []).filter((m) => m.status === "approved"),
    revoked: (members ?? []).filter((m) => m.status === "revoked"),
  };

  return (
    <>
      <Header isAdmin />
      <Page wide title="Members">
        {error && <Muted>Could not load members.</Muted>}
        <Section title="Waiting for approval" empty="No pending requests." members={groups.pending} selfId={viewer.userId} />
        <Section title="Approved" empty="No approved members." members={groups.approved} selfId={viewer.userId} />
        {groups.revoked.length > 0 && (
          <Section title="Revoked" empty="" members={groups.revoked} selfId={viewer.userId} />
        )}
      </Page>
    </>
  );
}

type Row = {
  id: string;
  user_id: string;
  role: "active" | "admin";
  status: "pending" | "approved" | "revoked";
  is_new_initiate: boolean;
  created_at: string;
  profiles: { full_name: string | null; preferred_name: string | null; email: string } | null;
};

function Section({ title, empty, members, selfId }: { title: string; empty: string; members: Row[]; selfId: string }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-sm font-semibold text-muted">
        {title} ({members.length})
      </h2>
      {members.length === 0 ? (
        <Muted>{empty}</Muted>
      ) : (
        <ul className="space-y-2">
          {members.map((m) => (
            <li key={m.id}>
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{m.profiles?.full_name || m.profiles?.email}</span>
                  {m.profiles?.preferred_name && <span className="text-sm text-muted">({m.profiles.preferred_name})</span>}
                  {m.role === "admin" && <Badge tone="accent">Admin</Badge>}
                  {m.is_new_initiate && <Badge>New initiate</Badge>}
                  {m.user_id === selfId && <Badge>You</Badge>}
                </div>
                <Muted>{m.profiles?.email} · requested {formatDateTime(m.created_at)}</Muted>
                <RowActions member={m} isSelf={m.user_id === selfId} />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

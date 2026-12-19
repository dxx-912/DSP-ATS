import { Suspense } from "react";
import { UserCheck } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { Avatar, Badge, EmptyState, List, Loading, Muted, Page, Section } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";
import { getActiveCycle } from "@/lib/data/cycle";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";
import { ManageMember, PendingActions } from "./row-actions";

export default function MembersPage() {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="Members"><Loading rows={6} /></Page></>}>
      <Members />
    </Suspense>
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

const nameOf = (m: Row) => m.profiles?.full_name || m.profiles?.email || "Unknown";

async function Members() {
  const viewer = await requireAdmin();
  const supabase = await createClient();
  // In admin view of a test cycle, its personas are the members. Otherwise real people only.
  const testCycle = await getActiveCycle(supabase).then((a) => (a?.cycle.is_test ? a.cycle : null));
  const query = supabase
    .from("members")
    .select(`id, user_id, role, status, is_new_initiate, created_at, profiles!inner(full_name, preferred_name, email${testCycle ? ", test_personas!inner(cycle_id)" : ""})`)
    .eq("profiles.is_test", Boolean(testCycle))
    .order("created_at", { ascending: true });
  const { data, error } = await (testCycle ? query.eq("profiles.test_personas.cycle_id", testCycle.id) : query);
  const members = (data ?? []) as unknown as Row[];

  const pending = members.filter((m) => m.status === "pending");
  const approved = members
    .filter((m) => m.status === "approved")
    .sort((a, b) => (a.role === b.role ? nameOf(a).localeCompare(nameOf(b)) : a.role === "admin" ? -1 : 1));
  const revoked = members.filter((m) => m.status === "revoked");
  const admins = approved.filter((m) => m.role === "admin").length;
  const initiates = approved.filter((m) => m.is_new_initiate).length;

  return (
    <>
      <MemberHeader isAdmin />
      <Page
        size="wide"
        title="Members"
        description={`${approved.length} approved · ${admins} admins · ${initiates} new initiates`}
      >
        {testCycle && (
          <p className="mb-5 rounded-xl bg-gold-soft px-4 py-3 text-sm text-gold-ink">
            These are the members of the test cycle {testCycle.name}. Exit testing to see real members.
          </p>
        )}
        {error && <Muted>Could not load members</Muted>}

        <Section title="Waiting for approval" count={pending.length}>
          {pending.length === 0 ? (
            <EmptyState icon={<UserCheck className="size-5" aria-hidden />} title="All caught up" className="py-7">
              New requests from actives show up here.
            </EmptyState>
          ) : (
            <List>
              {pending.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Avatar name={nameOf(m)} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {nameOf(m)}
                      {m.profiles?.preferred_name && <span className="font-normal text-muted"> ({m.profiles.preferred_name})</span>}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {m.profiles?.email} · <span className="tabular">{formatDateTime(m.created_at)}</span>
                    </p>
                  </div>
                  <PendingActions memberId={m.id} />
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section title="Approved" count={approved.length}>
          <List>
            {approved.map((m) => (
              <MemberRow key={m.id} m={m} isSelf={m.user_id === viewer.userId} />
            ))}
          </List>
        </Section>

        {revoked.length > 0 && (
          <Section title="Revoked" count={revoked.length}>
            <List>
              {revoked.map((m) => (
                <MemberRow key={m.id} m={m} isSelf={false} />
              ))}
            </List>
          </Section>
        )}
      </Page>
    </>
  );
}

function MemberRow({ m, isSelf }: { m: Row; isSelf: boolean }) {
  return (
    <li>
      <ManageMember
        member={{ id: m.id, role: m.role, status: m.status, is_new_initiate: m.is_new_initiate }}
        isSelf={isSelf}
        summary={
          <>
            <Avatar name={nameOf(m)} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <span className="truncate">{nameOf(m)}</span>
                {isSelf && <span className="shrink-0 text-xs font-normal text-muted">(you)</span>}
              </p>
              <p className="truncate text-xs text-muted">{m.profiles?.email}</p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              {m.role === "admin" && <Badge tone="purple">Admin</Badge>}
              {m.is_new_initiate && <Badge tone="gold">New initiate</Badge>}
            </div>
          </>
        }
      />
    </li>
  );
}

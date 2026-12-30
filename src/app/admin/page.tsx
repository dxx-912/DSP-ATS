import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight, FileText, FlaskConical, ShieldCheck } from "lucide-react";
import { MemberHeader } from "@/components/header";
import { List, Loading, Page, cx, focusRing } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/viewer";

const ITEMS = [
  { href: "/admin/applications", label: "Applications", detail: "Who has submitted, resumes and transcripts", icon: FileText },
  { href: "/admin/cycle", label: "Cycle", detail: "Events, dates, registration, application questions and status messages", icon: CalendarDays },
  { href: "/admin/members", label: "Members", detail: "Approve actives, roles and new initiates", icon: ShieldCheck },
  { href: "/admin/test-cycles", label: "Testing", detail: "Fake rush cycles to try every screen", icon: FlaskConical },
];

// The More tab on phones: admin screens used less often during an event.
export default function AdminPage() {
  return (
    <Suspense fallback={<><MemberHeader isAdmin /><Page size="wide" title="More"><Loading /></Page></>}>
      <More />
    </Suspense>
  );
}

async function More() {
  await requireAdmin();
  return (
    <>
      <MemberHeader isAdmin />
      <Page size="wide" title="More">
        <List>
          {ITEMS.map(({ href, label, detail, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className={cx("flex items-center gap-3 px-4 py-3.5", focusRing)}>
                <Icon className="size-5 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block text-xs text-muted">{detail}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
              </Link>
            </li>
          ))}
        </List>
      </Page>
    </>
  );
}

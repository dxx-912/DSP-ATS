import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Sparkles, Users } from "lucide-react";
import { Header } from "@/components/header";
import { Badge, Loading, Page, cx, focusRing } from "@/components/ui";
import { requireViewer } from "@/lib/auth/viewer";
import { createClient } from "@/lib/supabase/server";

export default function WelcomePage() {
  return (
    <>
      <Header />
      <Page>
        <Suspense fallback={<Loading rows={2} />}>
          <Choice />
        </Suspense>
      </Page>
    </>
  );
}

function ChoiceCard({
  href,
  icon,
  title,
  body,
  badge,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  body: string;
  badge?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cx(
        "group flex items-center gap-4 rounded-2xl border border-border bg-surface p-4 shadow-card",
        "transition-[border-color,box-shadow,transform] duration-150 ease-out hover:border-border-strong hover:shadow-pop active:scale-[0.99]",
        focusRing,
      )}
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{title}</span>
          {badge}
        </span>
        <span className="mt-0.5 block text-sm text-muted">{body}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-subtle transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

async function Choice() {
  const viewer = await requireViewer();
  if (viewer.member) redirect("/");
  if (viewer.rushee) redirect("/portal");

  const supabase = await createClient();
  const { data } = await supabase.rpc("registration_status");
  const reg = data?.[0];

  return (
    <div>
      <h1 className="font-display text-4xl leading-tight tracking-tight">Welcome</h1>
      <p className="mt-1 mb-6 text-sm break-words text-muted">Signed in as {viewer.email}</p>
      <div className="space-y-3">
        <ChoiceCard
          href="/welcome/rushee"
          icon={<Sparkles className="size-6" aria-hidden />}
          title="I'm rushing"
          body={reg ? `Register for ${reg.cycle_name} rush and follow your status.` : "Register for rush and follow your status."}
          badge={
            reg?.registration_open ? (
              <Badge tone="success" dot>Open</Badge>
            ) : (
              <Badge>Opens soon</Badge>
            )
          }
        />
        <ChoiceCard
          href="/welcome/active"
          icon={<Users className="size-6" aria-hidden />}
          title="I'm an active"
          body="Request member access. An admin will approve you."
        />
      </div>
    </div>
  );
}

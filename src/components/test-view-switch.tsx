"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, ShieldCheck, UserRound, Users } from "lucide-react";
import { switchTestView } from "@/app/admin/test-cycles/actions";
import { ErrorText, cx, focusRing } from "@/components/ui";
import type { TestView } from "@/lib/test-cycles/config";

const VIEWS = [
  { view: "admin", label: "Admin", detail: "Your own account, with admin tools", icon: ShieldCheck },
  { view: "active", label: "Active", detail: "What an approved member sees", icon: Users },
  { view: "rushee", label: "Rushee", detail: "The portal a rushee sees", icon: UserRound },
] as const satisfies readonly { view: TestView; label: string; detail: string; icon: typeof Users }[];

// The three ways to see a test cycle. `large` is the Testing page, the default is the banner.
// `locked`: a day by day test rush holds this seat for today. The other two are disabled
// here, and the database refuses them anyway.
export function TestViewSwitch({ cycleId, current, large, locked }: { cycleId: string; current: TestView | null; large?: boolean; locked?: TestView | null }) {
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<TestView | null>(null);
  const [error, setError] = useState<string>();

  const go = (view: TestView) => {
    setTarget(view);
    setError(undefined);
    start(async () => {
      const result = await switchTestView(cycleId, view);
      setError(result?.error);
    });
  };

  return (
    <div>
      <div role="group" aria-label="View test cycle as" className={cx("grid grid-cols-3", large ? "gap-2 sm:gap-3" : "gap-2")}>
        {VIEWS.map(({ view, label, detail, icon: Icon }) => {
          const on = view === current;
          const opening = pending && target === view;
          const shut = Boolean(locked && locked !== view);
          const ShownIcon = opening ? LoaderCircle : Icon;
          return (
            <button
              key={view}
              type="button"
              aria-pressed={on}
              disabled={pending || shut}
              title={shut ? "Your seat is locked for today. Press Next day to change it." : undefined}
              onClick={() => go(view)}
              className={cx(
                "flex items-center justify-center rounded-xl border font-semibold transition-colors duration-150 disabled:cursor-default",
                large ? "min-h-24 flex-col gap-1.5 px-2 py-3 text-center text-sm sm:text-base" : "h-11 gap-1.5 px-2 text-sm sm:gap-2",
                on
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border-strong bg-surface text-foreground hover:border-primary hover:bg-accent-soft",
                ((pending && !opening) || shut) && "opacity-50",
                focusRing,
              )}
            >
              <ShownIcon className={cx("shrink-0", large ? "size-6" : "size-4", opening && "animate-spin motion-reduce:animate-none")} aria-hidden />
              <span>
                {label}
                <span className={large ? undefined : "sr-only sm:not-sr-only"}> view</span>
              </span>
              {large && (
                <span className={cx("hidden text-xs font-normal sm:block", on ? "text-primary-foreground/80" : "text-muted")}>{detail}</span>
              )}
            </button>
          );
        })}
      </div>
      {locked && <p className="mt-1.5 text-xs">Seat locked for today: {VIEWS.find((v) => v.view === locked)?.label}. Press Next day to change it.</p>}
      <ErrorText className="mt-2">{error}</ErrorText>
    </div>
  );
}

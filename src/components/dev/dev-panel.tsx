"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { devSignIn } from "./actions";

type Account = { role: string; email: string; note: string; name: string | null; seeded: boolean };

const ROLE_TONE: Record<string, string> = {
  Admin: "bg-[#4e2a84] text-white",
  Active: "bg-[#ede7f7] text-[#4e2a84]",
  "New initiate": "bg-[#ede7f7] text-[#4e2a84]",
  Pending: "bg-[#fdf2e2] text-[#a65c06]",
  Rushee: "bg-[#faf3df] text-[#7a5a0c]",
  "New user": "bg-[#f1eff5] text-[#6a6476]",
};

// Floating account switcher. Rendered only in local development (see lib/dev/guard.ts).
export function DevPanel({ accounts, current }: { accounts: Account[]; current: string | null }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(devSignIn, {});
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !panel.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const currentAccount = accounts.find((a) => a.email === current);

  return (
    <div
      ref={panel}
      data-dev-switcher
      className="fixed bottom-20 left-3 z-50 font-sans text-[13px] text-[#19151f] md:bottom-4 md:left-4"
    >
      {open && (
        <div className="mb-2 w-[300px] overflow-hidden rounded-2xl border border-black/10 bg-white shadow-[0_16px_40px_-8px_rgb(0_0_0/0.25)]">
          <div className="flex items-center justify-between border-b border-black/5 px-3.5 py-2.5">
            <p className="font-semibold">Switch account</p>
            <span className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[10px] text-black/50">local only</span>
          </div>
          <ul className="max-h-[60vh] overflow-y-auto p-1.5">
            {accounts.map((a) => {
              const isCurrent = a.email === current;
              return (
                <li key={a.email}>
                  <form action={action}>
                    <input type="hidden" name="email" value={a.email} />
                    <button
                      type="submit"
                      disabled={pending || !a.seeded}
                      className={cx(
                        "flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors",
                        isCurrent ? "bg-[#f0ebf8]" : "hover:bg-black/[0.04]",
                        "disabled:opacity-50",
                      )}
                    >
                      <span className={cx("w-[84px] shrink-0 rounded-md px-1.5 py-1 text-center text-[11px] font-semibold", ROLE_TONE[a.role])}>
                        {a.role}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{a.name ?? a.email.split("@")[0]}</span>
                        <span className="block truncate text-[11px] text-black/50">{a.note}</span>
                      </span>
                      {isCurrent && <span className="size-2 shrink-0 rounded-full bg-[#1a7f45]" aria-label="Current" />}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
          <form action={action} className="flex gap-1.5 border-t border-black/5 p-2.5">
            <input
              name="email"
              placeholder="seed.rushee042@g.ucla.edu"
              className="h-9 min-w-0 flex-1 rounded-lg border border-black/10 px-2.5 text-[12px] outline-none focus:border-[#4e2a84]"
            />
            <button type="submit" disabled={pending} className="h-9 rounded-lg bg-[#19151f] px-3 text-[12px] font-medium text-white disabled:opacity-50">
              Go
            </button>
          </form>
          {state.error && <p className="px-3.5 pb-2.5 text-[12px] text-[#c4282d]">{state.error}</p>}
          {!accounts.some((a) => a.seeded) && (
            <p className="px-3.5 pb-2.5 text-[12px] text-black/60">No seed data. Run pnpm db:reset.</p>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-full border border-black/10 bg-[#19151f] pr-3.5 pl-2 text-[12px] font-medium text-white shadow-lg transition-transform active:scale-95"
      >
        <span className="rounded-full bg-[#e0b23a] px-1.5 py-0.5 text-[10px] font-bold text-[#19151f]">DEV</span>
        {pending ? "Switching..." : currentAccount ? currentAccount.role : current ? current.split("@")[0] : "Signed out"}
      </button>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, DoorOpen, FlaskConical, House, ShieldCheck, Users } from "lucide-react";
import { cx, focusRing } from "@/components/ui";

const ITEMS = [
  { href: "/home", label: "Home", icon: House, admin: false },
  { href: "/rushees", label: "Rushees", icon: Users, admin: false },
  { href: "/door", label: "Door", icon: DoorOpen, admin: false, door: true },
  { href: "/admin/check-in", label: "Check-in", icon: DoorOpen, admin: true },
  { href: "/admin/cycle", label: "Cycle", icon: CalendarDays, admin: true },
  { href: "/admin/members", label: "Members", icon: ShieldCheck, admin: true },
  { href: "/admin/test-cycles", label: "Testing", icon: FlaskConical, admin: true },
];

function useItems(isAdmin: boolean, door: boolean) {
  const path = usePathname();
  // Door actives get the Door tab. Admins have Check-in instead.
  return ITEMS.filter((i) => (i.door ? door && !isAdmin : isAdmin || !i.admin)).map((i) => ({
    ...i,
    active: path === i.href || path.startsWith(`${i.href}/`),
  }));
}

// Desktop: inline tabs in the top bar.
export function TopNav({ isAdmin, door }: { isAdmin: boolean; door: boolean }) {
  const items = useItems(isAdmin, door);
  return (
    <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cx(
            "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-150",
            i.active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground",
            focusRing,
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

// Phones: a fixed tab bar within thumb reach.
export function BottomNav({ isAdmin, door }: { isAdmin: boolean; door: boolean }) {
  const items = useItems(isAdmin, door);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="mx-auto flex max-w-md">
        {items.map(({ href, label, icon: Icon, active }) => (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
                active ? "text-accent" : "text-muted",
                focusRing,
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

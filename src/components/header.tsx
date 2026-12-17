import { Suspense } from "react";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { BottomNav, TopNav } from "@/components/nav-links";
import { Crest, cx, focusRing, pageWidth, type PageSize } from "@/components/ui";

function SignOut({ onHero }: { onHero?: boolean }) {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className={cx(
          "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors duration-150",
          onHero ? "text-white/75 hover:bg-white/10 hover:text-white" : "text-muted hover:bg-surface-2 hover:text-foreground",
          focusRing,
        )}
      >
        <LogOut className="size-4" aria-hidden />
        <span className="hidden sm:inline">Sign out</span>
        <span className="sr-only sm:hidden">Sign out</span>
      </button>
    </form>
  );
}

function Brand() {
  return (
    <Link href="/" className={cx("flex items-center gap-2.5 rounded-lg", focusRing)}>
      <Crest size="sm" />
      <span className="text-[15px] font-semibold tracking-tight">DSP Rush</span>
    </Link>
  );
}

// Members (actives and admins): top bar, plus a bottom tab bar on phones. The tabs read
// the path, which is not known ahead of time on pages like /rushees/[id], so they stream in.
export function MemberHeader({ isAdmin = false, door = false, size = "wide" }: { isAdmin?: boolean; door?: boolean; size?: PageSize }) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur">
        <div className={cx("mx-auto flex h-14 items-center justify-between gap-4 px-4", pageWidth(size))}>
          <div className="flex items-center gap-6">
            <Brand />
            <Suspense><TopNav isAdmin={isAdmin} door={door} /></Suspense>
          </div>
          <SignOut />
        </div>
      </header>
      <Suspense><BottomNav isAdmin={isAdmin} door={door} /></Suspense>
    </>
  );
}

// Everyone else: rushees, pending members, new users. `hero` sits on the purple band.
export function Header({ size = "narrow", hero }: { size?: PageSize; hero?: boolean }) {
  return (
    <header className={cx(hero ? "bg-hero text-hero-foreground" : "border-b border-border bg-surface")}>
      <div className={cx("mx-auto flex h-14 items-center justify-between px-4", pageWidth(size))}>
        <Brand />
        <SignOut onHero={hero} />
      </div>
    </header>
  );
}

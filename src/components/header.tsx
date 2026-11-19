import Link from "next/link";
import { signOut } from "@/app/login/actions";

export function Header({ isAdmin = false }: { isAdmin?: boolean }) {
  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex h-12 max-w-3xl items-center justify-between px-4">
        <Link href="/" className="font-semibold">DSP Rush</Link>
        <nav className="flex items-center gap-4 text-sm">
          {isAdmin && <Link href="/admin/members" className="text-muted">Members</Link>}
          <form action={signOut}>
            <button type="submit" className="text-muted">Sign out</button>
          </form>
        </nav>
      </div>
    </header>
  );
}

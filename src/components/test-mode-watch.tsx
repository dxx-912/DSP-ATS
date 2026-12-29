"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// The banner sits in the layout, which stays put while you move between tabs. Admin view can
// start or end in another browser, or run out, so check on every screen and on coming back
// to the tab. If it changed, reload, so the banner always matches the data below it.
export function TestModeWatch({ mode }: { mode: string | null }) {
  const path = usePathname();
  useEffect(() => {
    const abort = new AbortController();
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/test-mode", { cache: "no-store", signal: abort.signal });
        if (!res.ok || res.redirected) return;
        const now = (await res.json()) as { mode: string | null };
        if (!abort.signal.aborted && now.mode !== mode) location.reload();
      } catch {
        // No signal, or this screen is gone. The next check catches it.
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      abort.abort();
      document.removeEventListener("visibilitychange", check);
    };
  }, [mode, path]);
  return null;
}

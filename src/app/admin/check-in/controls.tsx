"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ErrorText } from "@/components/ui";
import { newCode, setCheckInOpen, type CheckInAdminState } from "./actions";

function useRun() {
  const [state, setState] = useState<CheckInAdminState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<CheckInAdminState>) => start(async () => setState(await fn()));
  return { state, pending, run };
}

export function OpenButton({ eventId }: { eventId: string }) {
  const { state, pending, run } = useRun();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => setCheckInOpen(eventId, true))}>
        {pending ? "Opening..." : "Open check-in"}
      </Button>
      <ErrorText className="text-xs">{state.error}</ErrorText>
    </div>
  );
}

export function OpenEventControls({ eventId }: { eventId: string }) {
  const { state, pending, run } = useRun();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => newCode(eventId))}>New code</Button>
        <Button variant="danger" size="sm" disabled={pending} onClick={() => run(() => setCheckInOpen(eventId, false))}>Close check-in</Button>
      </div>
      <ErrorText>{state.error}</ErrorText>
    </div>
  );
}

// Keeps the count current while this page is up at the door.
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 10_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

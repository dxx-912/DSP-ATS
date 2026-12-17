"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ErrorText, List, Select } from "@/components/ui";
import { newCode, setCheckInOpen, setDoorActive, type CheckInAdminState } from "./actions";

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

// Actives an admin picks to check people in by name.
export function DoorActives({ picked, others }: { picked: { id: string; name: string }[]; others: { id: string; name: string }[] }) {
  const { state, pending, run } = useRun();
  const [choice, setChoice] = useState("");
  return (
    <div className="space-y-3">
      {picked.length > 0 && (
        <List>
          {picked.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.name}</span>
              <Button variant="ghost" size="md" disabled={pending} onClick={() => run(() => setDoorActive(m.id, false))} aria-label={`Remove ${m.name} from the door`}>
                Remove
              </Button>
            </li>
          ))}
        </List>
      )}
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <Select aria-label="Choose an active" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose an active</option>
            {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </div>
        <Button
          className="h-12 shrink-0"
          disabled={pending || !choice}
          onClick={() => { run(() => setDoorActive(choice, true)); setChoice(""); }}
        >
          Add
        </Button>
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

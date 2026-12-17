"use client";

import { useState, useTransition } from "react";
import { undoCheckIn } from "@/app/door/actions";
import { Button, ErrorText } from "@/components/ui";

// Admins only. Asks first, because it can also remove votes.
export function UndoCheckIn({ eventId, rusheeId, name, voting, onDone }: {
  eventId: string;
  rusheeId: string;
  name: string;
  voting: boolean;
  onDone?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  if (!asking) {
    return (
      <Button variant="ghost" onClick={() => { setError(undefined); setAsking(true); }} aria-label={`Undo check-in for ${name}`}>
        Undo
      </Button>
    );
  }
  return (
    <div className="w-full rounded-xl bg-surface-2 p-3" role="group" aria-label={`Undo check-in for ${name}`}>
      <p className="text-sm">
        Undo the check-in for {name}?
        {voting && " Any votes for them this round go back to the actives who cast them."}
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button
          variant="danger"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await undoCheckIn(eventId, rusheeId).catch(() => ({ error: "No connection. Try again." }));
              if (res.error) return setError(res.error);
              setAsking(false);
              onDone?.();
            })
          }
        >
          {pending ? "Undoing..." : "Undo check-in"}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setAsking(false)}>Keep</Button>
      </div>
      <ErrorText className="mt-2">{error}</ErrorText>
    </div>
  );
}

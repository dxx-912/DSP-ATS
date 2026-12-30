"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { reopenApplication } from "./actions";

export function ReopenButton({ rusheeId, name, label }: { rusheeId: string; name: string; label: string }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <div>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        aria-label={confirm ? undefined : `${label} for ${name}`}
        onBlur={() => setConfirm(false)}
        onClick={() => {
          if (!confirm) return setConfirm(true);
          start(async () => {
            setError((await reopenApplication(rusheeId)).error);
            setConfirm(false);
          });
        }}
      >
        {pending ? "Working..." : confirm ? "Tap again to confirm" : label}
      </Button>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText, List, Select } from "@/components/ui";
import { closeVoting, openVoting, setException, type RoundsState } from "./actions";

const lost = (): RoundsState => ({ error: "No connection. Check the round before you try again." });

function useRun() {
  const [state, setState] = useState<RoundsState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<RoundsState>, after?: () => void) =>
    start(async () => {
      const res = await fn().catch(lost);
      setState(res);
      if (!res.error) after?.();
    });
  return { state, pending, run };
}

export function VotingButtons({ eventId, name, open }: { eventId: string; name: string; open: boolean }) {
  const { state, pending, run } = useRun();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <>
        <Button variant={open ? "danger" : "primary"} onClick={() => setAsking(true)}>{open ? "Close voting" : "Open voting"}</Button>
        <ErrorText className="mt-2">{state.error}</ErrorText>
      </>
    );
  }
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-sm">
        {open
          ? `Close voting for ${name}? This is final. Every active will see the totals, so it cannot be opened again.`
          : `Open voting for ${name}? Votes per active are locked from then on.`}
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button disabled={pending} onClick={() => run(() => (open ? closeVoting(eventId) : openVoting(eventId)), () => setAsking(false))}>
          {pending ? "Saving..." : open ? "Yes, close voting" : "Yes, open voting"}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setAsking(false)}>Cancel</Button>
      </div>
      <ErrorText className="mt-2">{state.error}</ErrorText>
    </div>
  );
}

type Person = { id: string; name: string };

// Rushees who can receive votes without checking in.
export function Exceptions({ eventId, picked, others }: { eventId: string; picked: Person[]; others: Person[] }) {
  const { state, pending, run } = useRun();
  const [choice, setChoice] = useState("");
  return (
    <div className="space-y-3">
      {picked.length > 0 && (
        <List>
          {picked.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 text-sm font-medium break-words">{p.name}</span>
              <Button variant="ghost" disabled={pending} onClick={() => run(() => setException(eventId, p.id, false))} aria-label={`Remove the exception for ${p.name}`}>Remove</Button>
            </li>
          ))}
        </List>
      )}
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <Select aria-label="Choose a rushee" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose a rushee</option>
            {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
        <Button className="h-12 shrink-0" disabled={pending || !choice} onClick={() => run(() => setException(eventId, choice, true), () => setChoice(""))}>Allow</Button>
      </div>
      <p className="text-xs text-muted">Removing an exception gives any votes for them back, unless they checked in.</p>
      <ErrorText>{state.error}</ErrorText>
    </div>
  );
}

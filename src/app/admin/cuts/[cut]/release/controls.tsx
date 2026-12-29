"use client";

import { useState, useTransition } from "react";
import { Button, Card, ErrorText } from "@/components/ui";
import { releaseCut, retryEmails } from "../../actions";

export function ReleaseButton({ cut, revision, count }: { cut: number; revision: number; count: number }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, go] = useTransition();
  if (!asking) return <Button size="lg" className="w-full sm:w-auto" onClick={() => setAsking(true)}>Release Cut {cut}</Button>;
  return (
    <Card>
      <p className="font-semibold">Release to all {count} people?</p>
      <p className="mt-1 text-sm text-muted">Their portals change right away and each gets an email. This cannot be undone.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          disabled={pending}
          onClick={() =>
            go(async () => {
              setError((await releaseCut(cut, revision).catch(() => ({ error: "No connection. Reload the page to see if it was released." }))).error);
            })
          }
        >
          {pending ? "Releasing..." : "Yes, release now"}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setAsking(false)}>Not yet</Button>
      </div>
      <ErrorText className="mt-3">{error}</ErrorText>
    </Card>
  );
}

export function RetryButton({ cutId, count }: { cutId: string; count: number }) {
  const [error, setError] = useState<string>();
  const [pending, go] = useTransition();
  return (
    <div className="mt-4">
      <Button disabled={pending} onClick={() => go(async () => setError((await retryEmails(cutId).catch(() => ({ error: "No connection. Try again." }))).error))}>
        {pending ? "Starting..." : `Send ${count} again`}
      </Button>
      <ErrorText className="mt-2">{error}</ErrorText>
    </div>
  );
}

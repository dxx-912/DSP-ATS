"use client";

import { useActionState } from "react";
import { Button, Card, ErrorText, Input } from "@/components/ui";
import { checkIn } from "./actions";

export function CheckInCard({ eventName }: { eventName: string }) {
  const [state, action, pending] = useActionState(checkIn, {});
  return (
    <Card className="border-gold/50 p-5">
      <h2 className="text-xl font-semibold tracking-tight">Check in to {eventName}</h2>
      <p className="mt-1 text-sm text-muted">Enter the code shown at the door.</p>
      <form action={action} className="mt-4 space-y-3">
        <Input
          name="code"
          aria-label="Event code"
          placeholder="Event code"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={10}
          required
          className="text-center text-xl font-semibold tracking-[0.25em] uppercase placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:normal-case"
        />
        <ErrorText>{state.error}</ErrorText>
        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "Checking in..." : "Check in"}
        </Button>
      </form>
    </Card>
  );
}

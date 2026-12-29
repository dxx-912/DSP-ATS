"use client";

import { useActionState } from "react";
import { Button, ErrorText, Input } from "@/components/ui";
import { requestAccess } from "./actions";

export function RequestAccessForm({ defaultName }: { defaultName?: string }) {
  const [state, action, pending] = useActionState(requestAccess, {});
  return (
    <form action={action} className="space-y-4">
      <Input label="Full name" name="fullName" autoComplete="name" defaultValue={defaultName} required />
      <Input label="Preferred name" optional name="preferredName" autoComplete="nickname" />
      <ErrorText>{state.error}</ErrorText>
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Sending..." : "Request access"}
      </Button>
    </form>
  );
}

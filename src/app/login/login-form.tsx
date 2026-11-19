"use client";

import { useActionState, useState } from "react";
import { Button, ErrorText, Input, Muted } from "@/components/ui";
import { sendCode, verifyCode, type LoginState } from "./actions";

export function LoginForm() {
  const [emailState, emailAction, sending] = useActionState(sendCode, { step: "email" } as LoginState);
  const [codeState, codeAction, verifying] = useActionState(verifyCode, { step: "code" } as LoginState);
  const [editingEmail, setEditingEmail] = useState(false);

  const showCode = emailState.step === "code" && !editingEmail;

  if (!showCode) {
    return (
      <form action={(fd) => { setEditingEmail(false); emailAction(fd); }} className="space-y-4">
        <Input
          label="UCLA email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@g.ucla.edu"
          defaultValue={emailState.email}
          required
          autoFocus
        />
        <ErrorText>{emailState.error}</ErrorText>
        <Button type="submit" disabled={sending} className="w-full">
          {sending ? "Sending..." : "Send code"}
        </Button>
      </form>
    );
  }

  return (
    <form action={codeAction} className="space-y-4">
      <Muted>We sent a 6 digit code to {emailState.email}.</Muted>
      <input type="hidden" name="email" value={emailState.email} />
      <Input
        label="Code"
        name="token"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        maxLength={7}
        required
        autoFocus
        className="tracking-[0.3em]"
      />
      <ErrorText>{codeState.error}</ErrorText>
      <Button type="submit" disabled={verifying} className="w-full">
        {verifying ? "Checking..." : "Sign in"}
      </Button>
      <button type="button" onClick={() => setEditingEmail(true)} className="w-full text-sm text-muted underline">
        Use a different email
      </button>
    </form>
  );
}

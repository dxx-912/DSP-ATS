"use client";

import { useActionState, useState } from "react";
import { ArrowLeft, Mail } from "lucide-react";
import { Button, ErrorText, Input, cx, focusRing } from "@/components/ui";
import { sendCode, verifyCode, type LoginState } from "./actions";

export function LoginForm() {
  const [emailState, emailAction, sending] = useActionState(sendCode, { step: "email" } as LoginState);
  const [codeState, codeAction, verifying] = useActionState(verifyCode, { step: "code" } as LoginState);
  const [editingEmail, setEditingEmail] = useState(false);

  const showCode = emailState.step === "code" && !editingEmail;

  if (!showCode) {
    return (
      <form action={(fd) => { setEditingEmail(false); emailAction(fd); }} className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Sign in</h2>
          <p className="mt-0.5 text-sm text-muted">We will email you a 6 digit code.</p>
        </div>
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
        <Button type="submit" size="lg" disabled={sending} className="w-full">
          {sending ? "Sending..." : "Send code"}
        </Button>
      </form>
    );
  }

  return (
    <form action={codeAction} className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Mail className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">Check your email</h2>
          <p className="mt-0.5 text-sm break-words text-muted">Code sent to {emailState.email}</p>
        </div>
      </div>
      <input type="hidden" name="email" value={emailState.email} />
      <Input
        label="6 digit code"
        name="token"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        maxLength={7}
        required
        autoFocus
        className="tabular text-center text-xl tracking-[0.4em]"
      />
      <ErrorText>{codeState.error}</ErrorText>
      <Button type="submit" size="lg" disabled={verifying} className="w-full">
        {verifying ? "Checking..." : "Sign in"}
      </Button>
      <button
        type="button"
        onClick={() => setEditingEmail(true)}
        className={cx("mx-auto flex items-center gap-1.5 rounded text-sm text-muted transition-colors hover:text-foreground", focusRing)}
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Use a different email
      </button>
    </form>
  );
}

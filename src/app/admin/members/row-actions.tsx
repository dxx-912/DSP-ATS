"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button, ErrorText } from "@/components/ui";
import { approve, revoke, setNewInitiate, setRole, type ActionResult } from "./actions";

type Member = { id: string; role: "active" | "admin"; status: "pending" | "approved" | "revoked"; is_new_initiate: boolean };

function useAct() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const act = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      setError(undefined);
      const res = await fn();
      setError(res.error);
      after?.();
    });
  return { pending, error, act };
}

export function PendingActions({ memberId }: { memberId: string }) {
  const { pending, error, act } = useAct();
  return (
    <div className="flex w-full flex-col items-stretch gap-1.5 sm:w-auto sm:items-end">
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => revoke(memberId))} className="flex-1 sm:flex-none">
          Deny
        </Button>
        <Button size="sm" disabled={pending} onClick={() => act(() => approve(memberId))} className="flex-1 sm:flex-none">
          Approve
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

export function ManageMember({ member, isSelf, summary }: { member: Member; isSelf: boolean; summary: ReactNode }) {
  const { pending, error, act } = useAct();
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown className="size-4 shrink-0 text-subtle transition-transform duration-150 group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-2 border-t border-border bg-surface-2/40 px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {member.status === "revoked" ? (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => approve(member.id))}>
              Restore access
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => act(() => setRole(member.id, member.role === "admin" ? "active" : "admin"))}
              >
                {member.role === "admin" ? "Make active" : "Make admin"}
              </Button>
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => setNewInitiate(member.id, !member.is_new_initiate))}>
                {member.is_new_initiate ? "Not a new initiate" : "Mark new initiate"}
              </Button>
              {!isSelf && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending}
                  onBlur={() => setConfirmRevoke(false)}
                  onClick={() => (confirmRevoke ? act(() => revoke(member.id), () => setConfirmRevoke(false)) : setConfirmRevoke(true))}
                >
                  {confirmRevoke ? "Tap again to revoke" : "Revoke"}
                </Button>
              )}
            </>
          )}
        </div>
        <ErrorText>{error}</ErrorText>
      </div>
    </details>
  );
}

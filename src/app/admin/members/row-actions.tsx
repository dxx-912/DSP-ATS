"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText } from "@/components/ui";
import { approve, revoke, setNewInitiate, setRole, type ActionResult } from "./actions";

type Member = { id: string; role: "active" | "admin"; status: "pending" | "approved" | "revoked"; is_new_initiate: boolean };

export function RowActions({ member, isSelf }: { member: Member; isSelf: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const act = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      setError(undefined);
      const res = await fn();
      setError(res.error);
      setConfirmRevoke(false);
    });

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {member.status === "pending" && (
          <>
            <Button disabled={pending} onClick={() => act(() => approve(member.id))}>Approve</Button>
            <Button variant="danger" disabled={pending} onClick={() => act(() => revoke(member.id))}>Deny</Button>
          </>
        )}
        {member.status === "revoked" && (
          <Button variant="secondary" disabled={pending} onClick={() => act(() => approve(member.id))}>Restore</Button>
        )}
        {member.status === "approved" && (
          <>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => act(() => setRole(member.id, member.role === "admin" ? "active" : "admin"))}
            >
              {member.role === "admin" ? "Make active" : "Make admin"}
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => act(() => setNewInitiate(member.id, !member.is_new_initiate))}
            >
              {member.is_new_initiate ? "Not a new initiate" : "Mark new initiate"}
            </Button>
            {!isSelf &&
              (confirmRevoke ? (
                <Button variant="danger" disabled={pending} onClick={() => act(() => revoke(member.id))}>
                  Tap again to revoke
                </Button>
              ) : (
                <Button variant="danger" disabled={pending} onClick={() => setConfirmRevoke(true)}>Revoke</Button>
              ))}
          </>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

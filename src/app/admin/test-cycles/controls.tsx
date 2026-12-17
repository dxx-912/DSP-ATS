"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Play, Trash2 } from "lucide-react";
import { Button, ErrorText, Input, Select, SuccessText } from "@/components/ui";
import { LIMITS, STAGES, STAGE_INFO, type Stage } from "@/lib/test-cycles/config";
import {
  createTestCycle,
  deleteTestCycle,
  moveToStage,
  simulateActivity,
  viewAsPersona,
  type FormState,
} from "./actions";

export function CreateTestCycleForm({ suggestedName }: { suggestedName: string }) {
  const [state, action, pending] = useActionState(createTestCycle, {});
  return (
    <form action={action} className="space-y-4">
      <Input label="Name" name="name" defaultValue={suggestedName} required maxLength={60} />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Rushees"
          type="number"
          name="rushees"
          defaultValue={40}
          min={LIMITS.rushees.min}
          max={LIMITS.rushees.max}
          className="tabular"
          hint={`${LIMITS.rushees.min} to ${LIMITS.rushees.max}`}
        />
        <Input
          label="Actives"
          type="number"
          name="actives"
          defaultValue={LIMITS.actives.max}
          min={LIMITS.actives.min}
          max={LIMITS.actives.max}
          className="tabular"
          hint={`${LIMITS.actives.min} to ${LIMITS.actives.max}. Real actives, e-board first.`}
        />
      </div>
      <Select label="Start at" name="stage" defaultValue="round2">
        {STAGES.map((s) => (
          <option key={s} value={s}>{STAGE_INFO[s].label}</option>
        ))}
      </Select>
      <Input
        label="Seed"
        type="number"
        name="seed"
        defaultValue={1}
        min={1}
        className="tabular"
        hint="The same seed and sizes give the same people, attendance and votes every time."
      />
      <ErrorText>{state.error}</ErrorText>
      <div className="flex items-center justify-end gap-3">
        {pending && <span className="text-sm text-muted">Creating accounts and photos. This can take a minute.</span>}
        <Button type="submit" disabled={pending}>{pending ? "Creating..." : "Create test cycle"}</Button>
      </div>
    </form>
  );
}

function useResult() {
  const [result, setResult] = useState<FormState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<FormState | void>) =>
    start(async () => {
      setResult({});
      setResult((await fn()) ?? {});
    });
  return { result, pending, run };
}

export function CycleControls({ cycleId, stage }: { cycleId: string; stage: Stage }) {
  const { result, pending, run } = useResult();
  const later = STAGES.slice(STAGES.indexOf(stage) + 1);
  const [picked, setTarget] = useState<Stage | "">("");
  // After a move, fall back to the next stage if the picked one is no longer ahead.
  const target = picked && later.includes(picked) ? picked : (later[0] ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const live = STAGE_INFO[stage].liveRound !== null;

  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 4000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {live && (
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => simulateActivity(cycleId))}>
            <Play className="size-4" aria-hidden />
            Simulate more of tonight
          </Button>
        )}
        <Button
          variant="danger"
          size="sm"
          disabled={pending}
          onClick={() => (confirmDelete ? run(() => deleteTestCycle(cycleId)) : setConfirmDelete(true))}
        >
          <Trash2 className="size-4" aria-hidden />
          {confirmDelete ? "Tap again to delete" : "Delete"}
        </Button>
      </div>

      {later.length > 0 && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Select label="Move to" value={target} onChange={(e) => setTarget(e.target.value as Stage)} disabled={pending}>
              {later.map((s) => (
                <option key={s} value={s}>{STAGE_INFO[s].label}</option>
              ))}
            </Select>
          </div>
          <Button disabled={pending || !target} onClick={() => target && run(() => moveToStage(cycleId, target))}>
            {pending ? "Working..." : "Go"}
          </Button>
        </div>
      )}

      <ErrorText>{result.error}</ErrorText>
      {result.notice && <SuccessText>{result.notice}</SuccessText>}
    </div>
  );
}

export function ViewAsButton({ userId, name }: { userId: string; name: string }) {
  const { result, pending, run } = useResult();
  return (
    <div className="flex shrink-0 flex-col items-end">
      <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => viewAsPersona(userId))} aria-label={`View as ${name}`}>
        {pending ? "Opening..." : "View as"}
      </Button>
      {result.error && <ErrorText className="mt-1 text-xs">{result.error}</ErrorText>}
    </div>
  );
}

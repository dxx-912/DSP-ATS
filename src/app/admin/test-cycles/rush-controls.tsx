"use client";

import { useActionState, useState, useTransition } from "react";
import { Square } from "lucide-react";
import { Button, ErrorText, Input, Select, SuccessText } from "@/components/ui";
import { PACES, PACE_LABEL, PATHS, PATH_LABEL, RUN_DEFAULTS, RUN_LIMITS, SEATS, SEAT_LABEL } from "@/lib/test-rush/config";
import { runCommand, startTestRush } from "./rush-actions";

export function StartRushForm() {
  const [state, action, pending] = useActionState(startTestRush, {});
  const [seat, setSeat] = useState<string>(RUN_DEFAULTS.seat);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Your seat" name="seat" value={seat} onChange={(e) => setSeat(e.target.value)}>
          {SEATS.map((s) => <option key={s} value={s}>{SEAT_LABEL[s]}</option>)}
        </Select>
        <Select label="Your path as a rushee" name="path" defaultValue={RUN_DEFAULTS.path} disabled={seat !== "rushee"} hint={seat === "rushee" ? "The admin bot's cuts follow it." : "For the rushee seat."}>
          {PATHS.map((p) => <option key={p} value={p}>{PATH_LABEL[p]}</option>)}
        </Select>
      </div>
      {seat !== "rushee" && <input type="hidden" name="path" value="votes" />}
      <Select label="Pace" name="pace" defaultValue={RUN_DEFAULTS.pace}>
        {PACES.map((p) => <option key={p} value={p}>{PACE_LABEL[p]}</option>)}
      </Select>
      <div className="grid grid-cols-3 gap-3">
        <Input label="Rushees" type="number" name="rushees" defaultValue={RUN_DEFAULTS.rushees} min={RUN_LIMITS.rushees.min} max={RUN_LIMITS.rushees.max} className="tabular" />
        <Input label="Actives" type="number" name="actives" defaultValue={RUN_DEFAULTS.actives} min={RUN_LIMITS.actives.min} max={RUN_LIMITS.actives.max} className="tabular" />
        <Input label="Seed" type="number" name="seed" defaultValue={RUN_DEFAULTS.seed} min={1} className="tabular" />
      </div>
      <ErrorText>{state.error}</ErrorText>
      <SuccessText>{state.notice}</SuccessText>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending ? "Starting..." : "Start test rush"}</Button>
      </div>
    </form>
  );
}

export function StopRunButton({ runId }: { runId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div>
      <Button variant="secondary" disabled={pending} onClick={() => start(async () => setError((await runCommand(runId, "stop")).error))}>
        <Square className="size-4" aria-hidden /> Stop run
      </Button>
      <ErrorText className="mt-1">{error}</ErrorText>
    </div>
  );
}

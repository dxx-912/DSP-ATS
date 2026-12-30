"use client";

import { useActionState, useState, useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { Badge, Button, ErrorText, Input, Switch, Textarea, cx, type Tone } from "@/components/ui";
import { createCycle, deleteQuestion, saveCycle, saveDeadline, saveEvent, saveQuestion, saveTemplate, setCycleStatus, type FormState } from "./actions";

function SaveRow({ state, pending, label = "Save" }: { state: FormState; pending: boolean; label?: string }) {
  return (
    <div className="space-y-2">
      <ErrorText>{state.error}</ErrorText>
      <div className="flex items-center justify-end gap-3">
        {state.savedAt && !pending && (
          <span key={state.savedAt} className="animate-[fade-out_2.4s_forwards] text-sm text-success">Saved</span>
        )}
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving..." : label}</Button>
      </div>
    </div>
  );
}

export function CycleSettingsForm({ id, name, registrationOpen }: { id: string; name: string; registrationOpen: boolean }) {
  const [state, action, pending] = useActionState(saveCycle, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <Input label="Name" name="name" defaultValue={name} required maxLength={60} />
      <Switch
        name="registration_open"
        defaultChecked={registrationOpen}
        label="Registration open"
        description="Open it before rush so rushees can make their profiles. Turn it off when rush starts."
      />
      <SaveRow state={state} pending={pending} />
    </form>
  );
}

export type EventFormValues = {
  id: string;
  round_number: number;
  name: string;
  location: string;
  starts_at: string;
  ends_at: string;
  voting_enabled: boolean;
  vote_budget: number;
  budget_locked: boolean;
  summary: string;
  badge: { label: string; tone: Tone } | null;
};

function Disclosure({ summary, children, defaultOpen }: { summary: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown className="size-4 shrink-0 text-subtle transition-transform duration-150 group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-border bg-surface-2/40 px-4 py-4">{children}</div>
    </details>
  );
}

export function EventEditor({ event }: { event: EventFormValues }) {
  const [state, action, pending] = useActionState(saveEvent, {});
  return (
    <Disclosure
      summary={
        <>
          <span className="tabular flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">
            {event.round_number}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{event.name}</span>
            <span className="block truncate text-xs text-muted">{event.summary}</span>
          </span>
          {event.badge && <Badge tone={event.badge.tone}>{event.badge.label}</Badge>}
        </>
      }
    >
      <form action={action} className="space-y-4">
        <input type="hidden" name="id" value={event.id} />
        <Input label="Event name" name="name" defaultValue={event.name} required />
        <Input label="Location" optional name="location" defaultValue={event.location} placeholder="Ackerman Grand Ballroom" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Starts" type="datetime-local" name="starts_at" defaultValue={event.starts_at} hint="Pacific time" />
          <Input label="Ends" type="datetime-local" name="ends_at" defaultValue={event.ends_at} />
        </div>
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <Switch name="voting_enabled" defaultChecked={event.voting_enabled} label="Voting" description="Actives vote on rushees this round" />
          <Input label="Votes per active" type="number" name="vote_budget" min={1} max={20} defaultValue={event.vote_budget} readOnly={event.budget_locked} hint={event.budget_locked ? "Locked, voting has opened" : undefined} className="tabular" />
        </div>
        <SaveRow state={state} pending={pending} label="Save event" />
      </form>
    </Disclosure>
  );
}

export function TemplateEditor({ id, label, tone, title, body }: { id: string; label: string; tone: Tone; title: string; body: string }) {
  const [state, action, pending] = useActionState(saveTemplate, {});
  return (
    <Disclosure
      summary={
        <>
          <Badge tone={tone} dot className="w-36 justify-start">{label}</Badge>
          <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
        </>
      }
    >
      <form action={action} className="space-y-4">
        <input type="hidden" name="id" value={id} />
        <Input label="Title" name="title" defaultValue={title} required maxLength={80} />
        <Textarea label="Message" name="body" defaultValue={body} rows={4} maxLength={1000} hint="Shown in the rushee portal. Emails never include it." />
        <SaveRow state={state} pending={pending} label="Save message" />
      </form>
    </Disclosure>
  );
}

export function DeadlineForm({ id, deadline }: { id: string; deadline: string }) {
  const [state, action, pending] = useActionState(saveDeadline, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <Input key={deadline} label="Application deadline" type="datetime-local" name="deadline" defaultValue={deadline} hint="Pacific time. 11:59 PM on the day of Aftermath, unless you change it. The application opens when you release Cut 2." />
      <SaveRow state={state} pending={pending} label="Save deadline" />
    </form>
  );
}

export type QuestionValues = { id: string; prompt: string; char_limit: number; sort_order: number };

function QuestionFields({ q, next }: { q?: QuestionValues; next?: number }) {
  return (
    <>
      <Textarea label="Question" name="prompt" defaultValue={q?.prompt} rows={3} maxLength={500} required />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Character limit" type="number" name="char_limit" min={50} max={5000} defaultValue={q?.char_limit ?? 1500} className="tabular" />
        <Input label="Position" type="number" name="sort_order" min={1} max={99} defaultValue={q?.sort_order ?? next} className="tabular" />
      </div>
    </>
  );
}

export function QuestionEditor({ q, number }: { q: QuestionValues; number: number }) {
  const [state, action, pending] = useActionState(saveQuestion, {});
  const [removing, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <Disclosure
      summary={
        <>
          <span className="tabular w-5 shrink-0 text-sm text-muted">{number}</span>
          <span className="min-w-0 flex-1 truncate text-sm">{q.prompt}</span>
        </>
      }
    >
      <form action={action} className="space-y-4">
        <input type="hidden" name="id" value={q.id} />
        <QuestionFields q={q} />
        <SaveRow state={state} pending={pending} label="Save question" />
      </form>
      <Button
        size="sm"
        variant="danger"
        className="mt-3"
        disabled={removing}
        onBlur={() => setConfirm(false)}
        onClick={() => {
          if (!confirm) return setConfirm(true);
          start(async () => {
            setError((await deleteQuestion(q.id)).error);
            setConfirm(false);
          });
        }}
      >
        {confirm ? "Tap again to delete" : "Delete question"}
      </Button>
      <ErrorText className="mt-2">{error}</ErrorText>
    </Disclosure>
  );
}

export function AddQuestion({ cycleId, next }: { cycleId: string; next: number }) {
  const [state, action, pending] = useActionState(saveQuestion, {});
  return (
    <Disclosure summary={<span className="min-w-0 flex-1 text-sm font-medium text-accent">Add a question</span>}>
      <form action={action} className="space-y-4">
        <input type="hidden" name="cycle_id" value={cycleId} />
        <QuestionFields key={next} next={next} />
        <SaveRow state={state} pending={pending} label="Add question" />
      </form>
    </Disclosure>
  );
}

export function CreateCycleForm() {
  const [state, action, pending] = useActionState(createCycle, {});
  return (
    <form action={action} className="space-y-3">
      <div className="flex gap-2">
        <Input name="name" placeholder="Spring 2027" aria-label="Cycle name" required maxLength={60} className="h-11" />
        <Button type="submit" disabled={pending} className="shrink-0">{pending ? "Creating..." : "Create"}</Button>
      </div>
      <p className="text-xs text-muted">Starts as a draft with the five default events and status messages.</p>
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}

export function CycleStatusButton({ id, to, label }: { id: string; to: "active" | "closed"; label: string }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant={to === "closed" ? "danger" : confirm ? "primary" : "secondary"}
        disabled={pending}
        onClick={() => {
          if (!confirm) return setConfirm(true);
          start(async () => {
            const res = await setCycleStatus(id, to);
            setError(res.error);
            setConfirm(false);
          });
        }}
        onBlur={() => setConfirm(false)}
        className={cx(confirm && to === "closed" && "border-danger bg-danger-soft")}
      >
        {pending ? "Working..." : confirm ? "Tap again to confirm" : label}
      </Button>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

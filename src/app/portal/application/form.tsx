"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CloudOff, LoaderCircle, Upload } from "lucide-react";
import { Button, Card, ErrorText, Textarea, cx } from "@/components/ui";
import { FileLink, type StoredFile } from "@/components/rushee/file-link";
import { MAX_FILE_BYTES, type Answers, type FileKind, type SaveReply } from "@/lib/applications/config";
import { Draft, type DraftState } from "@/lib/applications/draft";
import { finishUpload, startUpload, submitApplication } from "./actions";

export type Question = { id: string; prompt: string; char_limit: number };

async function save(rusheeId: string, answers: Answers): Promise<SaveReply> {
  const res = await fetch("/api/application", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rusheeId, answers }),
    // Lets the last save finish while the page closes. Browsers cap these at 64 KB.
    keepalive: JSON.stringify(answers).length < 15_000,
    signal: AbortSignal.timeout(10_000),
  });
  if (res.redirected) return { status: "refused", message: "You are signed out. Sign in again to continue." };
  if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
  const reply = (await res.json()) as SaveReply;
  if (reply?.status !== "saved" && reply?.status !== "refused") throw new Error("Not an answer");
  return reply;
}

// Drafts outlive the page, so a save keeps retrying while they look at their portal.
const drafts = new Map<string, Draft>();
function draftFor(rusheeId: string, stored: Answers) {
  if (typeof window === "undefined") return new Draft(stored, (a) => save(rusheeId, a));
  let draft = drafts.get(rusheeId);
  if (!draft) {
    draft = new Draft(stored, (a) => save(rusheeId, a));
    drafts.set(rusheeId, draft);
    window.addEventListener("online", draft.flush);
  }
  return draft;
}

export function ApplicationForm({ rusheeId, questions, stored, files }: {
  rusheeId: string;
  questions: Question[];
  stored: Answers;
  files: StoredFile[];
}) {
  const router = useRouter();
  const [draft] = useState(() => draftFor(rusheeId, stored));
  const state = useSyncExternalStore(draft.subscribe, draft.getState, draft.getState);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  const [submitting, start] = useTransition();
  const [uploading, setUploading] = useState(0);

  useEffect(() => draft.sync(stored), [draft, stored]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void draft.flush();
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (draft.unsaved) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onLeave);
      void draft.flush();
    };
  }, [draft]);

  const answer = (q: Question) => state.answers[q.id] ?? "";
  const missing = [
    ...questions.flatMap((q, i) => (answer(q).trim() ? [] : [`question ${i + 1}`])),
    ...(["resume", "transcript"] as const).filter((k) => !files.some((f) => f.kind === k)),
  ];
  const tooLong = questions.some((q) => answer(q).length > q.char_limit);

  const submit = () =>
    start(async () => {
      setError(undefined);
      try {
        const res = await submitApplication(rusheeId, Object.fromEntries(questions.map((q) => [q.id, answer(q)])));
        if (res.error) {
          setConfirm(false);
          return setError(res.error);
        }
        draft.stop();
        drafts.delete(rusheeId);
        window.removeEventListener("online", draft.flush);
        router.refresh();
        window.scrollTo({ top: 0 });
      } catch {
        setError("No connection. Your application was not submitted. Try again.");
      }
    });

  return (
    <div className="space-y-4">
      {/* Follows them down the page, so a failed save is seen while typing. */}
      {(state.phase === "offline" || state.phase === "refused") && (
        <p role="alert" className="sticky top-2 z-10 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger shadow-card">
          {state.phase === "offline" ? "Your last changes are not saved. Trying again." : `Your last changes are not saved. ${state.message ?? ""}`}
        </p>
      )}
      {questions.map((q, i) => (
        <Card key={q.id} className="p-5">
          <Textarea
            label={<span>{i + 1}. {q.prompt}</span>}
            value={answer(q)}
            onChange={(e) => {
              setConfirm(false);
              draft.set(q.id, e.target.value);
            }}
            onBlur={() => void draft.flush()}
            rows={7}
            maxLength={Math.max(q.char_limit, answer(q).length)}
            disabled={submitting}
            hint={<span className={cx("tabular", answer(q).length > q.char_limit && "text-danger")}>{answer(q).length} of {q.char_limit} characters</span>}
          />
        </Card>
      ))}

      {(["resume", "transcript"] as const).map((kind) => (
        <FileCard
          key={kind}
          kind={kind}
          file={files.find((f) => f.kind === kind)}
          disabled={submitting}
          onBusy={(busy) => {
            setConfirm(false);
            setUploading((n) => n + (busy ? 1 : -1));
          }}
        />
      ))}

      <Card className="p-5">
        <SaveStatus state={state} />
        {missing.length > 0 && <p className="mt-2 text-sm text-muted">Still needed: {missing.join(", ")}.</p>}
        {tooLong && <p className="mt-2 text-sm text-danger">One of your answers is over the limit.</p>}
        {confirm && <p className="mt-3 text-sm">You cannot change it after you submit. Ready?</p>}
        <ErrorText className="mt-3">{error}</ErrorText>
        <div className="mt-4 flex gap-2">
          {confirm && <Button variant="secondary" size="lg" className="flex-1" disabled={submitting} onClick={() => setConfirm(false)}>Not yet</Button>}
          <Button size="lg" className="flex-1" disabled={submitting || uploading > 0 || missing.length > 0 || tooLong} onClick={() => (confirm ? submit() : setConfirm(true))}>
            {submitting ? "Submitting..." : confirm ? "Yes, submit" : "Submit application"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function SaveStatus({ state }: { state: DraftState }) {
  const [Icon, text] = {
    idle: [Check, "Your draft saves as you type."] as const,
    waiting: [LoaderCircle, "Saving..."] as const,
    saving: [LoaderCircle, "Saving..."] as const,
    saved: [Check, "Draft saved"] as const,
    offline: [CloudOff, "Not saved. No connection, trying again."] as const,
    refused: [CloudOff, `Not saved. ${state.message ?? ""}`] as const,
  }[state.phase];
  const bad = state.phase === "offline" || state.phase === "refused";
  return (
    <p role="status" data-draft={state.phase} className={cx("flex items-center gap-2 text-sm", bad ? "text-danger" : "text-muted")}>
      <Icon className="size-4 shrink-0" aria-hidden />
      {text}
    </p>
  );
}

// Sends the file straight to storage. fetch cannot report upload progress, so this does not use it.
function put(url: string, file: File, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`HTTP ${xhr.status}`)));
    xhr.onerror = xhr.ontimeout = () => reject(new Error("No connection"));
    xhr.send(file);
  });
}

const FILE_TEXT: Record<FileKind, { title: string; note: string }> = {
  resume: { title: "Resume", note: "PDF, up to 10 MB. Actives can read it." },
  transcript: { title: "Transcript", note: "PDF, up to 10 MB. Only the rush admins can open it. An unofficial transcript is fine." },
};

function FileCard({ kind, file, disabled, onBusy }: { kind: FileKind; file?: StoredFile; disabled: boolean; onBusy: (busy: boolean) => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const { title, note } = FILE_TEXT[kind];

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = ""; // so picking the same file again fires a change
    if (!picked) return;
    if (picked.type !== "application/pdf" && !/\.pdf$/i.test(picked.name)) return setError("Choose a PDF file.");
    if (picked.size > MAX_FILE_BYTES) return setError("The file must be under 10 MB.");
    setError(undefined);
    setProgress(0);
    onBusy(true);
    try {
      const to = await startUpload(kind);
      if ("error" in to) return setError(to.error);
      await put(to.url, picked, setProgress);
      const done = await finishUpload(kind, to.path, picked.name);
      if (done.error) return setError(done.error);
      router.refresh();
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setProgress(null);
      onBusy(false);
    }
  }

  return (
    <Card className="p-5" data-file={kind}>
      <h2 className="text-sm font-medium">{title}</h2>
      <p className="mt-1 text-xs text-muted">{note}</p>
      {file && <FileLink file={file} className="mt-3" />}
      <ErrorText className="mt-3">{error}</ErrorText>
      <Button variant="secondary" className="mt-3 w-full" disabled={disabled || progress !== null} onClick={() => input.current?.click()}>
        <Upload className="size-4" aria-hidden />
        {progress === null ? (file ? `Replace ${kind}` : `Choose ${kind}`) : progress < 100 ? `Uploading ${progress}%` : "Checking..."}
      </Button>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={onPick} tabIndex={-1} aria-label={title} />
    </Card>
  );
}

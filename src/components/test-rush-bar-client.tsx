"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Pause, Play, SkipForward, Square } from "lucide-react";
import { myRunStatus, recordScreen, runCommand } from "@/app/admin/test-cycles/rush-actions";
import { DayButtons } from "@/components/test-rush-day-buttons";
import { Button, ErrorText, cx } from "@/components/ui";
import { DAY_PARTS, SEAT_LABEL, TEST_CHROME_ATTR, type DayPart, type RunStatus } from "@/lib/test-rush/config";

const POLL_MS = 2_000;
const SETTLE_MS = 1_200;

function left(deadline: string | null, now: number) {
  if (!deadline) return null;
  const s = Math.round((new Date(deadline).getTime() - now) / 1000);
  if (s <= 0) return "now";
  return s >= 120 ? `${Math.round(s / 60)} min` : `${s}s`;
}

// What is on screen: rendered text only, so pages the router keeps hidden are left out,
// and without the test tool's own bar and banner.
function screenText() {
  let text = document.body.innerText;
  for (const el of document.querySelectorAll<HTMLElement>(`[${TEST_CHROME_ATTR}]`)) {
    const own = el.innerText.trim();
    if (own) text = text.replace(own, "");
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

// Sends each new screen to the run's record, once it stops changing.
function useScreenRecorder(on: boolean) {
  const path = usePathname();
  const last = useRef("");
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const send = () => {
      const text = screenText();
      const key = `${location.pathname}${location.search}\n${text}`;
      if (!text || key === last.current) return;
      last.current = key;
      void recordScreen(`${location.pathname}${location.search}`, text).catch(() => {});
    };
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(send, SETTLE_MS);
    };
    later();
    const observer = new MutationObserver(later);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [on, path]);
}

export function TestRushBarClient({ initial }: { initial: RunStatus }) {
  const [run, setRun] = useState<RunStatus | null>(initial);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const live = Boolean(run && ["starting", "running"].includes(run.status));
  useScreenRecorder(live);

  // In a day by day run the view switch and the clock live in the page, not the bar.
  // When the day moves on or the seat locks, reload the page around the bar.
  const router = useRouter();
  const dayKey = run?.mode === "days" ? `${run.day_index}:${run.day_state}:${run.day_seat ?? ""}` : "";
  const lastDay = useRef(dayKey);
  useEffect(() => {
    if (dayKey === lastDay.current) return;
    lastDay.current = dayKey;
    router.refresh();
  }, [dayKey, router]);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const next = await myRunStatus().catch(() => undefined);
      if (!stop && next !== undefined) setRun(next);
    };
    const poll = setInterval(tick, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      stop = true;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, []);

  if (!run) return null;
  if (run.mode === "days") return <DayBar run={run} now={now} refresh={async () => {
    const next = await myRunStatus().catch(() => undefined);
    if (next !== undefined) setRun(next);
  }} />;
  const send = (cmd: "pause" | "resume" | "next" | "stop") =>
    start(async () => {
      setError((await runCommand(run.id, cmd)).error);
      const next = await myRunStatus().catch(() => undefined);
      if (next !== undefined) setRun(next);
    });
  const due = left(run.deadline, now);
  const stale = live && run.heartbeat_at && now - new Date(run.heartbeat_at).getTime() > 20_000;
  const done = ["passed", "failed", "stopped", "error"].includes(run.status);

  return (
    <div {...{ [TEST_CHROME_ATTR]: "" }} data-test-rush-bar className="border-b border-border bg-surface-2 text-sm">
      <div className="mx-auto max-w-4xl px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">
              Test rush · {SEAT_LABEL[run.seat]} seat · {run.stage ?? "Setting up"}
              {run.paused && <span className="font-normal text-warning"> · Paused</span>}
              {done && <span className={cx("font-normal", run.status === "passed" ? "text-success" : "text-danger")}> · {run.status === "passed" ? "Passed" : run.status === "failed" ? "Failed" : run.status === "stopped" ? "Stopped" : "Runner error"}</span>}
            </p>
            <p className="truncate text-xs text-muted">
              {stale ? "The runner is not answering. Is pnpm test-rush still running?" : (run.result_summary ?? run.happening ?? "")}
              {!done && run.bots_total > 0 && <span className="tabular"> · Bots {run.bots_acted} of {run.bots_total}</span>}
            </p>
          </div>
          {live && (
            <div className="flex shrink-0 gap-1.5">
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => send(run.paused ? "resume" : "pause")} aria-label={run.paused ? "Resume" : "Pause"}>
                {run.paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
                <span className="hidden sm:inline">{run.paused ? "Resume" : "Pause"}</span>
              </Button>
              {(run.pace === "step" || run.todo) && (
                <Button size="sm" variant={run.waiting_for_next ? "primary" : "secondary"} disabled={pending} onClick={() => send("next")} title={run.pace === "step" ? "Go to the next step" : "Go on without doing this"}>
                  <SkipForward className="size-4" aria-hidden />
                  Next
                </Button>
              )}
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => send("stop")} aria-label="Stop run" title="Stop the run. The report is still written.">
                <Square className="size-4" aria-hidden />
                <span className="hidden sm:inline">Stop</span>
              </Button>
            </div>
          )}
        </div>
        {live && run.todo && (
          <p className="mt-1.5 rounded-lg bg-gold-soft px-2.5 py-1.5 text-xs text-gold-ink">
            <span className="font-semibold">Your turn:</span> {run.todo}
            {due && <span className="tabular"> · {due === "now" ? "Time is up, the run goes on without you" : `${due} left`}</span>}
          </p>
        )}
        <ErrorText className="mt-1">{error}</ErrorText>
      </div>
    </div>
  );
}

const DONE_LABEL: Record<string, string> = { passed: "Passed", failed: "Failed", stopped: "Stopped", error: "Runner error" };

// Day by day: the day, today's seat, the parts of the day as they go, and the buttons.
function DayBar({ run, now, refresh }: { run: RunStatus; now: number; refresh: () => Promise<void> }) {
  const live = ["starting", "running"].includes(run.status);
  const done = run.status in DONE_LABEL;
  const stale = live && run.heartbeat_at && now - new Date(run.heartbeat_at).getTime() > 20_000;
  const due = left(run.deadline, now);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const skip = () =>
    start(async () => {
      setError((await runCommand(run.id, "next").catch(() => ({ error: "No connection. Try again." }))).error);
      await refresh();
    });
  const seat = run.day_seat ? `${SEAT_LABEL[run.day_seat]} seat, locked for today` : "No seat yet";
  const parts = Object.keys(DAY_PARTS) as DayPart[];

  return (
    <div {...{ [TEST_CHROME_ATTR]: "" }} data-test-rush-bar data-day-state={run.day_state ?? ""} className="border-b border-border bg-surface-2 text-sm">
      <div className="mx-auto max-w-4xl space-y-1.5 px-4 py-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">
            Test rush · Day {run.day_index + 1}{run.days_total ? ` of ${run.days_total}` : ""}{run.day_label ? ` · ${run.day_label}` : ""}
            {done && <span className={cx("font-normal", run.status === "passed" ? "text-success" : "text-danger")}> · {DONE_LABEL[run.status]}</span>}
          </p>
          <p className="truncate text-xs text-muted" data-day-seat={run.day_seat ?? ""}>
            {seat}
            {run.day_state === "running" && run.day_part && <> · {DAY_PARTS[run.day_part]}</>}
            {run.day_state === "done" && <> · Today is played</>}
            {!done && run.bots_total > 0 && <span className="tabular"> · Bots {run.bots_acted} of {run.bots_total}</span>}
          </p>
          <p className="text-xs text-muted">{stale ? "The runner is not answering. Is pnpm test-rush still running?" : (run.result_summary ?? run.happening ?? "")}</p>
        </div>
        {live && run.day_state === "running" && (
          <ol className="flex flex-wrap gap-1 text-xs" aria-label="Parts of today">
            {parts.map((p) => (
              <li key={p} className={cx("rounded-full px-2 py-0.5", p === run.day_part ? "bg-primary text-primary-foreground" : "bg-surface text-muted")}>{DAY_PARTS[p]}</li>
            ))}
          </ol>
        )}
        {live && run.cut_due && <p className="text-xs font-medium text-warning">{run.cut_due}</p>}
        {live && run.day_state === "pick" && (
          <p className="rounded-lg bg-gold-soft px-2.5 py-1.5 text-xs text-gold-ink">
            <span className="font-semibold">Pick your seat for today</span> with the Admin, Active or Rushee view button. It locks until Next day.
          </p>
        )}
        {live && run.todo && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gold-soft px-2.5 py-1.5 text-xs text-gold-ink">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">Your turn:</span> {run.todo}
              {due && <span className="tabular"> · {due === "now" ? "Time is up, the run goes on without you" : `${due} left`}</span>}
            </p>
            {run.deadline && (
              <Button size="sm" variant="secondary" disabled={pending} onClick={skip} title="Go on without doing this">
                <SkipForward className="size-4" aria-hidden /> Skip
              </Button>
            )}
          </div>
        )}
        {live && <DayButtons run={run} size="sm" onSent={() => void refresh()} />}
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  );
}

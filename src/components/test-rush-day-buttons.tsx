"use client";

import { useState, useTransition } from "react";
import { CalendarArrowUp, Flag, Play } from "lucide-react";
import { runCommand, type RunCommand } from "@/app/admin/test-cycles/rush-actions";
import { Button, ErrorText, cx } from "@/components/ui";
import type { RunStatus } from "@/lib/test-rush/config";

// Run today, Next day and Finish, for a day by day test rush. On the control bar and the
// Testing screen. The database decides what is allowed and says why not.
export function DayButtons({ run, size = "md", onSent, className }: {
  run: Pick<RunStatus, "id" | "day_state" | "day_seat" | "day_index" | "days_total">;
  size?: "sm" | "md";
  onSent?: () => void;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [finishing, setFinishing] = useState(false);
  const send = (cmd: RunCommand) =>
    start(async () => {
      const r = await runCommand(run.id, cmd).catch(() => ({ error: "No connection. Try again." }));
      setError(r.error);
      setFinishing(false);
      onSent?.();
    });
  const state = run.day_state;
  const last = run.days_total > 0 && run.day_index >= run.days_total - 1;
  const busy = pending || state === "moving";

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-1.5">
        <Button size={size} variant={state === "ready" ? "primary" : "secondary"} disabled={busy || state === "running" || !run.day_seat} onClick={() => send("run_today")} data-day-button="run_today">
          <Play className="size-4" aria-hidden /> Run today
        </Button>
        <Button size={size} variant={state === "done" && !last ? "primary" : "secondary"} disabled={busy || last} onClick={() => send("next_day")} data-day-button="next_day" title={last ? "Bid Interviews are the last day for now" : "Go to 9 AM the next day"}>
          <CalendarArrowUp className="size-4" aria-hidden /> Next day
        </Button>
        {finishing ? (
          <span className={cx("flex items-center gap-1.5", size === "sm" && "text-xs")} role="group" aria-label="Finish the run">
            <Button size={size} variant="danger" disabled={pending} onClick={() => send("stop")}>Finish and check</Button>
            <Button size={size} variant="ghost" disabled={pending} onClick={() => setFinishing(false)}>Keep going</Button>
          </span>
        ) : (
          <Button size={size} variant="ghost" disabled={pending} onClick={() => setFinishing(true)} title="End the run, compare every record with the database and write the report">
            <Flag className="size-4" aria-hidden /> Finish
          </Button>
        )}
      </div>
      <ErrorText className="mt-1">{error}</ErrorText>
    </div>
  );
}

"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, Badge, Button, ErrorText, Input, List, cx, focusRing } from "@/components/ui";
import { fromDecisions, planCut } from "@/lib/cuts";
import { saveCut } from "../actions";

export type BoardRow = { id: string; name: string; year: string; photo: string | null; score: number; votes: Record<string, number>; attended: number[]; comments: number };

export function CutBoard({ cut, rows, rounds, suggested, saved }: {
  cut: number;
  rows: BoardRow[];
  rounds: number[];
  suggested: number;
  saved: { revision: number; decisions: { rushee_id: string; advance: boolean; by_hand: boolean }[] } | null;
}) {
  const router = useRouter();
  const [start] = useState(() =>
    saved ? fromDecisions(rows, saved.decisions) : { cutoff: suggested < rows.length ? suggested : Math.ceil(rows.length / 2), byHand: new Map<string, boolean>() },
  );
  const [cutoff, setCutoff] = useState(start.cutoff);
  const [byHand, setByHand] = useState<ReadonlyMap<string, boolean>>(start.byHand);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, go] = useTransition();

  const plan = useMemo(() => planCut(rows, cutoff, byHand), [rows, cutoff, byHand]);
  const tied = plan.rows.filter((r) => r.tied);

  function choose(ids: string[], to: boolean | null) {
    setAsking(false);
    setByHand((old) => {
      const next = new Map(old);
      for (const id of ids) if (to === null) next.delete(id); else next.set(id, to);
      return next;
    });
  }
  const save = () =>
    go(async () => {
      const res = await saveCut(cut, plan.rows.filter((r) => r.choice === "in").map((r) => r.row.id), [...byHand.keys()], saved?.revision ?? 0)
        .catch(() => ({ error: "No connection. Reload the page to see if it was saved." }));
      if (res.error) return setError(res.error);
      router.push(`/admin/cuts/${cut}/release`);
    });

  return (
    <>
      <div className="mb-4 max-w-xs">
        <Input
          label="How many move on"
          type="number"
          inputMode="numeric"
          min={0}
          max={rows.length}
          value={cutoff}
          onChange={(e) => { setAsking(false); setCutoff(Math.max(0, Math.min(rows.length, Math.floor(Number(e.target.value) || 0)))); }}
          className="tabular"
          hint={`Out of ${rows.length}. You can also choose people one by one below.`}
        />
      </div>

      {plan.tie !== null && (
        <div className="mb-4 rounded-2xl border border-gold/50 bg-gold-soft p-4 text-gold-ink" role="status" data-tie>
          <p className="font-semibold">{tied.length} people are tied at {plan.tie} {plan.tie === 1 ? "vote" : "votes"}</p>
          <p className="mt-1 text-sm">
            The cutoff lands in the middle of this tie.{" "}
            {plan.undecided > 0 ? `Choose in or out for each of them below. ${plan.undecided} left.` : "You have chosen for each of them."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => choose(tied.map((t) => t.row.id), true)}>All in</Button>
            <Button variant="secondary" onClick={() => choose(tied.map((t) => t.row.id), false)}>All out</Button>
          </div>
        </div>
      )}

      <List>
        {plan.rows.map(({ row, rank, choice, byHand: hand, tied: isTied }) => (
          <li key={row.id} data-rushee={row.id} data-choice={choice} className={cx("px-3 py-3", isTied ? "bg-gold-soft/60" : choice === "out" && "bg-surface-2/60")}>
            <div className="flex items-center gap-3">
              <span className="tabular w-7 shrink-0 text-right text-sm text-muted">{rank}</span>
              <Avatar src={row.photo} name={row.name} size="sm" />
              <div className="min-w-0 flex-1">
                <Link href={`/rushees/${row.id}`} prefetch={false} className={cx("rounded text-[15px] leading-snug font-medium break-words", focusRing)}>{row.name}</Link>
                <p className="tabular mt-0.5 text-xs text-muted">
                  {rounds.map((r) => `R${r}: ${row.votes[r] ?? 0}${row.attended.includes(r) ? "" : " (absent)"}`).join(" · ")}
                  {row.comments > 0 && ` · ${row.comments} ${row.comments === 1 ? "comment" : "comments"}`}
                </p>
              </div>
              <span className="tabular shrink-0 text-lg font-semibold" aria-label={`${row.score} votes`}>{row.score}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 pl-10">
              {([["in", "In", true], ["out", "Out", false]] as const).map(([value, label, to]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={choice === value}
                  aria-label={`${label}: ${row.name}`}
                  onClick={() => choose([row.id], to)}
                  className={cx(
                    "h-11 min-w-16 rounded-xl border px-4 text-sm font-medium transition-colors",
                    choice !== value ? "border-border-strong bg-surface text-muted" : to ? "border-primary bg-primary text-primary-foreground" : "border-foreground bg-foreground text-background",
                    focusRing,
                  )}
                >
                  {label}
                </button>
              ))}
              {isTied && <Badge tone="gold">Tied</Badge>}
              {hand && !isTied && <Badge>By hand</Badge>}
              {hand && <Button variant="ghost" className="ml-auto px-2" onClick={() => choose([row.id], null)} aria-label={`Use the ranking for ${row.name}`}>Reset</Button>}
            </div>
          </li>
        ))}
      </List>

      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t border-border bg-surface px-4 py-3 shadow-pop md:bottom-0">
        <div className="mx-auto max-w-4xl">
          <ErrorText className="mb-2">{error}</ErrorText>
          <p className="tabular text-sm" data-cut-count>
            <span className="text-base font-semibold">{plan.in}</span> move on, <span className="text-base font-semibold">{plan.out}</span> do not
            {plan.undecided > 0 && <span className="font-medium text-gold-ink">, {plan.undecided} tied and not chosen</span>}
          </p>
          {asking ? (
            <div className="mt-2">
              <p className="text-sm text-muted">Save this cut? Rushees see nothing until you release it, and you can change it until then.</p>
              <div className="mt-2 flex gap-2">
                <Button disabled={pending} onClick={save}>{pending ? "Saving..." : "Yes, save the cut"}</Button>
                <Button variant="secondary" disabled={pending} onClick={() => setAsking(false)}>Keep editing</Button>
              </div>
            </div>
          ) : (
            <Button className="mt-2 w-full sm:w-auto" disabled={plan.undecided > 0 || plan.in === 0} onClick={() => { setError(undefined); setAsking(true); }}>
              {plan.undecided > 0 ? "Settle the tie first" : "Save the cut"}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

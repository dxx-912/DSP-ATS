"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CloudOff, LoaderCircle, Minus, Plus, Search } from "lucide-react";
import { Avatar, Button, EmptyState, List, cx, focusRing } from "@/components/ui";
import { Ballot, total, type BallotState, type SaveReply, type SaveRequest, type Votes } from "@/lib/votes/ballot";

type Person = { id: string; name: string; preferred: string | null; year: string; photo: string | null };

async function send(request: SaveRequest): Promise<SaveReply> {
  const res = await fetch("/api/votes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(10_000),
  });
  // Signed out: the app answers with the sign in page, which is not a saved vote.
  if (res.redirected) return { status: "refused", message: "You are signed out. Sign in again to vote." };
  if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
  const reply = (await res.json()) as SaveReply;
  if (!["saved", "stale", "closed", "refused"].includes(reply?.status)) throw new Error("Not an answer");
  return reply;
}

// Ballots outlive the page, so a save keeps retrying while they look at a profile.
// Keyed by voter and round: another person on the same phone gets their own.
const ballots = new Map<string, Ballot>();
function ballotFor(eventId: string, voter: string, budget: number, stored: { revision: number; votes: Votes }) {
  if (typeof window === "undefined") return new Ballot({ eventId, voter, budget, ...stored, send });
  const key = `${voter}:${eventId}`;
  let ballot = ballots.get(key);
  if (!ballot) {
    ballot = new Ballot({ eventId, voter, budget, ...stored, send });
    ballots.set(key, ballot);
    window.addEventListener("online", ballot.retry);
  }
  return ballot;
}

// Each page load brings new links for the same photos. Keep the first one while it still
// works, so a refresh on weak signal does not download every photo again.
const links = new Map<string, { url: string; at: number }>();
function steadyLink(url: string | null) {
  if (!url || typeof window === "undefined") return url;
  const path = url.split("?")[0];
  const kept = links.get(path);
  if (kept && Date.now() - kept.at < 8 * 60_000) return kept.url;
  links.set(path, { url, at: Date.now() });
  return url;
}

export function VoteBoard({ eventId, voter, budget, stored, people }: {
  eventId: string;
  voter: string;
  budget: number;
  stored: { revision: number; votes: Votes };
  people: Person[];
}) {
  const router = useRouter();
  const [ballot] = useState(() => ballotFor(eventId, voter, budget, stored));
  const state = useSyncExternalStore(ballot.subscribe, ballot.getState, ballot.getState);
  const [query, setQuery] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const q = useDeferredValue(query.trim().toLowerCase());

  useEffect(() => ballot.sync(stored), [ballot, stored]);

  // Back on this page after a while: more people may have checked in.
  const loadedAt = useRef(0);
  useEffect(() => {
    loadedAt.current = Date.now();
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      ballot.retry();
      if (Date.now() - loadedAt.current > 20_000) {
        loadedAt.current = Date.now();
        router.refresh();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (ballot.unsaved) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [ballot, router]);

  const used = total(state.votes);
  const left = budget - used;
  const locked = state.phase === "closed";
  const visible = useMemo(
    () => people.filter((p) => (!onlyMine || state.votes[p.id]) && (!q || `${p.name} ${p.preferred ?? ""}`.toLowerCase().includes(q))),
    [people, q, onlyMine, state.votes],
  );

  return (
    <>
      <div className="sticky top-14 z-20 -mx-4 mb-3 bg-background/95 px-4 pt-1 pb-3 backdrop-blur">
        <div className="flex gap-2">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">Search rushees</span>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name"
              className="h-11 w-full rounded-xl border border-border-strong bg-surface pr-3 pl-10 text-base outline-none transition-[border-color,box-shadow] focus:border-primary focus:ring-4 focus:ring-primary/10"
            />
          </label>
          <Button variant={onlyMine ? "primary" : "secondary"} aria-pressed={onlyMine} onClick={() => setOnlyMine(!onlyMine)}>My votes</Button>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState title={people.length === 0 ? "Nobody has checked in yet" : onlyMine && !q ? "You have not voted yet" : "No one here matches"}>
          Only people checked in to this event can receive votes.
        </EmptyState>
      ) : (
        <List>
          {visible.map((p) => {
            const n = state.votes[p.id] ?? 0;
            return (
              <li key={p.id} className={cx("flex items-center gap-3 px-3 py-2.5", n > 0 && "bg-accent-soft/60")} data-rushee={p.id}>
                <Link href={`/rushees/${p.id}`} prefetch={false} className={cx("flex min-w-0 flex-1 items-center gap-3 rounded-xl", focusRing)}>
                  <Avatar src={steadyLink(p.photo)} name={p.name} size="lg" />
                  <span className="min-w-0">
                    <span className="block text-[15px] leading-snug font-medium break-words">
                      {p.name}
                      {p.preferred && <span className="font-normal text-muted"> ({p.preferred})</span>}
                    </span>
                    <span className="block text-xs text-muted">{p.year}</span>
                  </span>
                </Link>
                <div className="flex shrink-0 items-center">
                  {n > 0 && (
                    <>
                      <Button variant="secondary" className="size-11 px-0" disabled={locked} onClick={() => ballot.set(p.id, n - 1)} aria-label={`Take a vote from ${p.name}`}>
                        <Minus className="size-4" aria-hidden />
                      </Button>
                      <span className="tabular w-8 text-center text-lg font-semibold" data-count>{n}</span>
                    </>
                  )}
                  <Button variant={n > 0 ? "primary" : "secondary"} className="size-11 px-0" disabled={locked || left <= 0} onClick={() => ballot.set(p.id, n + 1)} aria-label={`Give a vote to ${p.name}`}>
                    <Plus className="size-4" aria-hidden />
                  </Button>
                </div>
              </li>
            );
          })}
        </List>
      )}
      <p className="mt-4 text-center text-xs text-subtle">Someone missing? They show up here once they check in.</p>
      <div className="mt-2 text-center">
        <Button variant="ghost" onClick={() => router.refresh()}>Refresh list</Button>
      </div>

      <StatusBar state={state} used={used} budget={budget} onRetry={ballot.retry} />
    </>
  );
}

const STATUS: Record<BallotState["phase"], { text: string; tone: string }> = {
  saved: { text: "Saved", tone: "text-success" },
  saving: { text: "Saving...", tone: "text-muted" },
  offline: { text: "Not saved. No connection, trying again.", tone: "text-danger" },
  refused: { text: "Not saved", tone: "text-danger" },
  closed: { text: "Voting is closed", tone: "text-muted" },
};

// Sits above the tab bar. It says "Saved" only once the server has confirmed these votes.
function StatusBar({ state, used, budget, onRetry }: { state: BallotState; used: number; budget: number; onRetry: () => void }) {
  const { text, tone } = STATUS[state.phase];
  const Icon = state.phase === "saved" ? Check : state.phase === "saving" ? LoaderCircle : state.phase === "closed" ? null : CloudOff;
  return (
    <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t border-border bg-surface px-4 py-3 shadow-pop md:bottom-0">
      <div className="mx-auto max-w-4xl">
        {state.notice && <p role="alert" className="mb-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{state.notice}</p>}
        <div className="flex min-h-11 items-center justify-between gap-3">
          <p className="tabular shrink-0 text-[15px] font-semibold">{used} of {budget} votes used</p>
          <div className="flex items-center gap-2">
            <p role="status" data-vote-status={state.phase} className={cx("flex items-center gap-1.5 text-sm font-medium", tone)}>
              {Icon && <Icon className={cx("size-4 shrink-0", state.phase === "saving" && "animate-spin motion-reduce:animate-none")} aria-hidden />}
              {text}
            </p>
            {state.phase === "offline" && <Button size="md" variant="secondary" onClick={onRetry}>Try now</Button>}
          </div>
        </div>
      </div>
    </div>
  );
}

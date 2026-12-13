"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Avatar, Badge, List, cx, focusRing } from "@/components/ui";
import { INTERNAL, type InternalStatus } from "@/lib/status";

export type RosterRow = {
  id: string;
  name: string;
  preferred: string | null;
  pronouns: string | null;
  year: string;
  major: string;
  photo: string | null;
  status: InternalStatus;
  attended: boolean[];
};

type Filter = "all" | "tonight" | "no-photo";

export function Roster({
  rows,
  rounds,
  currentEventIndex,
}: {
  rows: RosterRow[];
  rounds: { id: string; name: string; round: number }[];
  currentEventIndex: number;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const q = useDeferredValue(query.trim().toLowerCase());

  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (filter === "tonight" && !(currentEventIndex >= 0 && r.attended[currentEventIndex])) return false;
        if (filter === "no-photo" && r.photo) return false;
        if (!q) return true;
        return `${r.name} ${r.preferred ?? ""} ${r.major}`.toLowerCase().includes(q);
      }),
    [rows, q, filter, currentEventIndex],
  );

  const chips: { key: Filter; label: string; count: number; show: boolean }[] = [
    { key: "all", label: "All", count: rows.length, show: true },
    {
      key: "tonight",
      label: currentEventIndex >= 0 ? `At ${rounds[currentEventIndex].name}` : "Checked in",
      count: currentEventIndex >= 0 ? rows.filter((r) => r.attended[currentEventIndex]).length : 0,
      show: currentEventIndex >= 0,
    },
    { key: "no-photo", label: "No photo", count: rows.filter((r) => !r.photo).length, show: true },
  ];

  return (
    <div>
      <div className="sticky top-14 z-20 -mx-4 mb-3 bg-background/95 px-4 pt-1 pb-3 backdrop-blur">
        <label className="relative block">
          <span className="sr-only">Search rushees</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or major"
            className="h-11 w-full rounded-xl border border-border-strong bg-surface pr-10 pl-10 text-base outline-none transition-[border-color,box-shadow] focus:border-primary focus:ring-4 focus:ring-primary/10 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className={cx("absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface-2", focusRing)}
              aria-label="Clear search"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </label>
        <div className="mt-2.5 flex gap-2 overflow-x-auto">
          {chips
            .filter((c) => c.show)
            .map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setFilter(c.key)}
                aria-pressed={filter === c.key}
                className={cx(
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors",
                  filter === c.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong bg-surface text-muted hover:text-foreground",
                  focusRing,
                )}
              >
                {c.label}
                <span className={cx("tabular text-xs", filter === c.key ? "text-white/75" : "text-subtle")}>{c.count}</span>
              </button>
            ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">No rushees match</p>
      ) : (
        <List>
          {visible.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
              <Avatar src={r.photo} name={r.name} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">
                  {r.name}
                  {r.preferred && <span className="font-normal text-muted"> ({r.preferred})</span>}
                </p>
                <p className="truncate text-xs text-muted">
                  {r.year} · {r.major}
                  {r.pronouns && ` · ${r.pronouns}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <div className="flex gap-1" aria-label="Attendance">
                  {rounds.map((round, i) => (
                    <span
                      key={round.id}
                      title={`${round.name}: ${r.attended[i] ? "attended" : "not checked in"}`}
                      className={cx(
                        "tabular flex size-5 items-center justify-center rounded text-[10px] font-semibold",
                        r.attended[i] ? "bg-success-soft text-success" : "bg-surface-2 text-subtle",
                      )}
                    >
                      {round.round}
                    </span>
                  ))}
                </div>
                {r.status !== "active" && (
                  <Badge tone={INTERNAL[r.status].tone} className="hidden sm:inline-flex">{INTERNAL[r.status].label}</Badge>
                )}
              </div>
            </li>
          ))}
        </List>
      )}
      <p className="tabular mt-3 text-center text-xs text-subtle">
        Showing {visible.length} of {rows.length}
      </p>
    </div>
  );
}

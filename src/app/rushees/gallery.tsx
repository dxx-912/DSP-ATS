"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { PhotoTile } from "@/components/rushee/photo-tile";
import { cx, focusRing } from "@/components/ui";

export type GalleryRow = {
  id: string;
  name: string;
  preferred: string | null;
  year: string;
  major: string;
  photo: string | null;
  here: boolean;
};

export function Gallery({ rows, eventName }: { rows: GalleryRow[]; eventName: string | null }) {
  const [query, setQuery] = useState("");
  const [onlyHere, setOnlyHere] = useState(false);
  const q = useDeferredValue(query.trim().toLowerCase());
  const hereCount = useMemo(() => rows.filter((r) => r.here).length, [rows]);

  const visible = useMemo(
    () => rows.filter((r) => (!onlyHere || r.here) && (!q || `${r.name} ${r.preferred ?? ""} ${r.major}`.toLowerCase().includes(q))),
    [rows, q, onlyHere],
  );

  const chips = [
    { on: false, label: "All", count: rows.length },
    ...(eventName && hereCount > 0 ? [{ on: true, label: `At ${eventName}`, count: hereCount }] : []),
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
        {chips.length > 1 && (
          <div className="mt-2.5 flex gap-2 overflow-x-auto">
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => setOnlyHere(c.on)}
                aria-pressed={onlyHere === c.on}
                className={cx(
                  "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
                  onlyHere === c.on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong bg-surface text-muted hover:text-foreground",
                  focusRing,
                )}
              >
                {c.label}
                <span className={cx("tabular text-xs", onlyHere === c.on ? "text-white/75" : "text-subtle")}>{c.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">No rushees match</p>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-6" data-gallery>
          {visible.map((r) => (
            <li key={r.id} className="min-w-0">
              <Link href={`/rushees/${r.id}`} className={cx("block rounded-2xl", focusRing)}>
                <span className="relative block">
                  <PhotoTile src={r.photo} name={r.name} />
                  {r.here && (
                    <span className="absolute right-1.5 bottom-1.5 flex size-5 items-center justify-center rounded-full bg-success text-white ring-2 ring-surface">
                      <Check className="size-3" strokeWidth={3.5} aria-label="Checked in" />
                    </span>
                  )}
                </span>
                <span className="mt-1.5 line-clamp-2 text-sm leading-tight font-medium break-words">
                  {r.name}
                  {r.preferred && <span className="font-normal text-muted"> ({r.preferred})</span>}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted">{r.year}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="tabular mt-5 text-center text-xs text-subtle">
        Showing {visible.length} of {rows.length}
      </p>
    </div>
  );
}

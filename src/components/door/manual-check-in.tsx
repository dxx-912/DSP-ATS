"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { checkInByName, searchDoor, type DoorMatch } from "@/app/door/actions";
import { Avatar, Badge, Button, ErrorText, List } from "@/components/ui";

// Find someone by name and check them in. For admins and door actives.
export function ManualCheckIn({ eventId }: { eventId: string }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; matches: DoorMatch[]; error?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [problems, setProblems] = useState<Record<string, string>>({});
  const latest = useRef("");
  const q = query.trim();

  useEffect(() => {
    latest.current = q;
    if (q.length < 2) return;
    const t = setTimeout(async () => {
      const res = await searchDoor(eventId, q).catch(() => ({ matches: [], error: "No connection. Try again." }));
      // A slow answer to an older search must not replace a newer one.
      if (latest.current === q) setResult({ query: q, ...res });
    }, 250);
    return () => clearTimeout(t);
  }, [q, eventId]);

  async function onCheckIn(id: string) {
    setBusy(id);
    setProblems((p) => ({ ...p, [id]: "" }));
    const res = await checkInByName(eventId, id).catch(() => ({ error: "No connection. Try again." }));
    setBusy(null);
    if (res.error) setProblems((p) => ({ ...p, [id]: res.error! }));
    else setDone((d) => new Set(d).add(id));
  }

  const shown = q.length >= 2 ? result : null;
  return (
    <div>
      <label className="relative block">
        <span className="sr-only">Search by name</span>
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name"
          autoComplete="off"
          className="h-12 w-full rounded-xl border border-border-strong bg-surface pr-3 pl-10 text-base outline-none transition-[border-color,box-shadow] focus:border-primary focus:ring-4 focus:ring-primary/10"
        />
      </label>
      <div className="mt-3" aria-live="polite">
        {shown?.error && <ErrorText>{shown.error}</ErrorText>}
        {shown && !shown.error && shown.matches.length === 0 && (
          <p className="py-6 text-center text-sm text-muted">Not on the list for this event</p>
        )}
        {shown && shown.matches.length > 0 && (
          <List>
            {shown.matches.map((m) => (
              <li key={m.id} className="px-3 py-3">
                <div className="flex items-center gap-3">
                  <Avatar src={m.photo} name={m.name} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-snug font-medium break-words">
                      {m.name}
                      {m.preferred && <span className="font-normal text-muted"> ({m.preferred})</span>}
                    </p>
                    <p className="truncate text-xs text-muted">{m.year}</p>
                  </div>
                  {m.checkedIn || done.has(m.id) ? (
                    <Badge tone="success" dot>Checked in</Badge>
                  ) : (
                    <Button disabled={busy !== null} onClick={() => onCheckIn(m.id)}>
                      {busy === m.id ? "Saving..." : "Check in"}
                    </Button>
                  )}
                </div>
                {problems[m.id] && <p role="alert" className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{problems[m.id]}</p>}
              </li>
            ))}
          </List>
        )}
      </div>
    </div>
  );
}

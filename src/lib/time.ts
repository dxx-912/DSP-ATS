// Timestamps are stored in UTC and always shown in Los Angeles time.
export const TIME_ZONE = "America/Los_Angeles";

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, ...o });

const dateTime = fmt({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const time = fmt({ hour: "numeric", minute: "2-digit" });
const weekdayDate = fmt({ weekday: "short", month: "short", day: "numeric" });
const longDate = fmt({ weekday: "long", month: "long", day: "numeric" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });

export function formatDateTime(iso: string) {
  return dateTime.format(new Date(iso));
}

export function formatTime(iso: string) {
  return time.format(new Date(iso));
}

export function formatDay(iso: string) {
  return weekdayDate.format(new Date(iso));
}

export function formatLongDay(iso: string) {
  return longDate.format(new Date(iso));
}

// Whole days between two instants, counted on the Los Angeles calendar.
export function laDayDiff(iso: string, now = new Date()) {
  const a = new Date(`${dayKey.format(new Date(iso))}T00:00:00Z`).getTime();
  const b = new Date(`${dayKey.format(now)}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86_400_000);
}

// "Tonight", "Tomorrow", "Thu, Nov 21"
export function relativeDay(iso: string, now = new Date()) {
  const d = laDayDiff(iso, now);
  if (d === 0) return Number(fmt({ hour: "numeric", hourCycle: "h23" }).format(new Date(iso))) >= 17 ? "Tonight" : "Today";
  if (d === 1) return "Tomorrow";
  if (d === -1) return "Yesterday";
  return formatDay(iso);
}

// "Tonight · 7:00 to 9:30 PM"
export function formatEventWhen(startsAt: string | null, endsAt: string | null, now = new Date()) {
  if (!startsAt) return "Date to be announced";
  const start = formatTime(startsAt);
  if (!endsAt) return `${relativeDay(startsAt, now)} · ${start}`;
  const end = formatTime(endsAt);
  // "7:00 to 9:30 PM" when both are PM, "11:00 AM to 1:00 PM" otherwise.
  const startShort = start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start;
  return `${relativeDay(startsAt, now)} · ${startShort} to ${end}`;
}

// Value for <input type="datetime-local"> in Los Angeles time.
export function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const parts = Object.fromEntries(
    fmt({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

// Parses a datetime-local value as Los Angeles wall clock time. Returns UTC ISO.
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const asUtc = new Date(`${value}:00Z`);
  // Offset of LA at that moment (handles DST): compare the wall clock LA shows for asUtc.
  const shown = toLocalInput(asUtc.toISOString());
  const diff = new Date(`${shown}:00Z`).getTime() - asUtc.getTime();
  return new Date(asUtc.getTime() - diff).toISOString();
}

export function daysAgo(days: number, now = new Date()) {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

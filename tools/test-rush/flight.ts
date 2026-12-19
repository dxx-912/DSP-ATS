// Reads the value a Next server action returned from its Flight (RSC) reply. Only the
// action's own value is decoded: plain JSON, which is all the app's actions return.

type Rows = Map<string, string>;

function splitRows(buf: Buffer): Rows {
  const rows: Rows = new Map();
  let i = 0;
  while (i < buf.length) {
    const colon = buf.indexOf(0x3a, i);
    if (colon < 0) break;
    const id = buf.subarray(i, colon).toString();
    const tag = buf[colon + 1];
    if (tag === 0x54 /* T: text with a hex byte length */) {
      const comma = buf.indexOf(0x2c, colon + 2);
      const len = parseInt(buf.subarray(colon + 2, comma).toString(), 16);
      rows.set(id, JSON.stringify(buf.subarray(comma + 1, comma + 1 + len).toString()));
      i = comma + 1 + len;
      continue;
    }
    const end = buf.indexOf(0x0a, colon + 1);
    const line = buf.subarray(colon + 1, end < 0 ? buf.length : end).toString();
    // Tagged rows (modules, hints, errors) start with a capital letter. Keep the JSON ones.
    rows.set(id, /^[A-Z]/.test(line) ? line : line);
    i = end < 0 ? buf.length : end + 1;
  }
  return rows;
}

function decode(value: unknown, rows: Rows, depth = 0): unknown {
  if (depth > 50) return value;
  if (typeof value === "string") {
    if (!value.startsWith("$")) return value;
    if (value.startsWith("$$")) return value.slice(1);
    if (value === "$undefined") return undefined;
    if (value === "$NaN") return NaN;
    if (value === "$Infinity") return Infinity;
    if (value === "$-Infinity") return -Infinity;
    if (value.startsWith("$D")) return new Date(value.slice(2));
    if (value.startsWith("$n")) return BigInt(value.slice(2));
    const ref = /^\$@?([0-9a-f]+)$/.exec(value);
    if (ref && rows.has(ref[1])) {
      const raw = rows.get(ref[1])!;
      if (/^E/.test(raw)) throw new ActionThrew(raw.slice(1));
      try {
        return decode(JSON.parse(raw), rows, depth + 1);
      } catch (e) {
        if (e instanceof ActionThrew) throw e;
        return raw;
      }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => decode(v, rows, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v, rows, depth + 1)]));
  }
  return value;
}

export class ActionThrew extends Error {}

// The `a` of the root row is the action's return value.
export function actionValue(body: Buffer): unknown {
  const rows = splitRows(body);
  const root = rows.get("0");
  if (!root) return undefined;
  const parsed = JSON.parse(root) as { a?: unknown };
  return decode(parsed.a, rows);
}

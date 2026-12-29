// What a rushee can reach: every table, every function, the refused actions and the pages.
// A snapshot is taken before an admin saves a cut and again just before the release. The
// two must match exactly, and neither may hold anything a rushee should never read.
import { createHash } from "node:crypto";
import { HttpError } from "./client";
import { photoBlob, photoFor } from "./setup";
import { problem, saw, type Bot, type World } from "./world";

export type Snapshot = Record<string, string>;

const NONE = ["comments", "rushee_pipeline", "votes", "vote_ballots", "cuts", "cut_decisions", "email_log", "audit_log", "door_actives", "members", "test_runs", "test_run_screens"] as const;
const OWN = { rushees: "user_id", profiles: "user_id", check_ins: "rushee_id", rushee_releases: "rushee_id", test_personas: "user_id" } as const;
const OTHER = ["cycles", "events", "status_templates"] as const;

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

// Signed photo links change on every read. The file they point at is what matters.
const scrub = (s: string) =>
  s
    .replace(/(\/storage\/v1\/object\/sign\/[^?"\s]+)\?token=[^"\s&]+/g, "$1")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg\b/g, ".jpg");

// Some other rushee's profile, as a rushee might type it in: the same id every time.
const SOMEONE = "4f3c2b1a-0000-4000-8000-000000000001";

// Photos of rushees in the run, to try opening someone else's. The service role only reads
// where the files are, the way a rushee might guess a path.
let photoCache: Promise<{ id: string; path: string }[]> | null = null;
function photoPaths(w: World) {
  photoCache ??= (async () => {
    const { data } = await w.svc.from("rushees").select("id, registration_photo_path").eq("cycle_id", w.cycleId).not("registration_photo_path", "is", null).limit(20);
    return (data ?? []).map((r) => ({ id: r.id, path: r.registration_photo_path! }));
  })();
  return photoCache;
}

// Runs a few at a time, so 16 rushees probing at once do not swamp the local stack.
async function few(fns: (() => Promise<unknown>)[], n = 4) {
  for (let i = 0; i < fns.length; i += n) await Promise.all(fns.slice(i, i + n).map((f) => f()));
}

export async function snapshot(w: World, b: Bot, why: string): Promise<Snapshot> {
  for (let i = 0; ; i++) {
    const s = await snapshotOnce(w, b, why, i === 2);
    if (i === 2 || !Object.values(s).some((v) => /fetch failed|ECONNRESET|HTTP 5\d\d/.test(v))) return s;
  }
}

async function snapshotOnce(w: World, b: Bot, why: string, last: boolean): Promise<Snapshot> {
  const s: Snapshot = {};
  const db = b.session.db;
  const leaks: string[] = [];
  const own = { user_id: b.userId, rushee_id: b.rusheeId };

  await few([
    ...NONE.map((t) => async () => {
      const { data, error } = await db.from(t).select("*").limit(50);
      s[`table ${t}`] = stable({ data, error: error?.message });
      if (data?.length) leaks.push(`read ${data.length} rows of ${t}`);
    }),
    ...(Object.keys(OWN) as (keyof typeof OWN)[]).map((t) => async () => {
      const { data, error } = await db.from(t).select("*").limit(500);
      s[`table ${t}`] = stable({ data, error: error?.message });
      const col = OWN[t];
      const others = (data ?? []).filter((r) => (r as Record<string, unknown>)[col] !== own[col]);
      if (others.length) leaks.push(`read ${others.length} other rows of ${t}`);
    }),
    ...OTHER.map((t) => async () => {
      const { data, error } = await db.from(t).select("*").limit(50);
      s[`table ${t}`] = stable({ data, error: error?.message });
      if (t === "events" && (data ?? []).some((e) => (e as Record<string, unknown>).checkin_code)) leaks.push("read a check-in code");
      if (t === "cycles" && (data ?? []).some((c) => (c as { id: string }).id !== w.cycleId)) leaks.push("read another cycle");
    }),
  ]);

  const events = [...w.events.values()];
  const rpc = async (label: string, run: () => PromiseLike<{ data: unknown; error: { message: string } | null }>, mustBeEmpty = true) => {
    const { data, error } = await run();
    s[`rpc ${label}`] = stable({ data, error: error?.message });
    const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
    if (mustBeEmpty && rows) leaks.push(`${label} answered`);
  };
  await few([
    () => rpc("cut_status 1", () => db.rpc("cut_status", { p_cut: 1 })),
    () => rpc("cut_status 2", () => db.rpc("cut_status", { p_cut: 2 })),
    () => rpc("cut_board 1", () => db.rpc("cut_board", { p_cut: 1 })),
    () => rpc("cut_board 2", () => db.rpc("cut_board", { p_cut: 2 })),
    () => rpc("registration_status", () => db.rpc("registration_status"), false),
    () => rpc("my_test_run", () => db.rpc("my_test_run"), false),
    () => rpc("my_test_context", () => db.rpc("my_test_context"), false),
    // Comments, on their own profile and someone else's, and the counts.
    () => rpc("rushee_comments own", () => db.rpc("rushee_comments", { p_rushee_id: b.rusheeId ?? SOMEONE })),
    () => rpc("rushee_comments other", async () => {
      const other = w.bots.find((x) => x.person.role === "rushee" && x.rusheeId && x !== b)?.rusheeId ?? SOMEONE;
      return db.rpc("rushee_comments", { p_rushee_id: other });
    }),
    () => rpc("comment_counts", () => db.rpc("comment_counts")),
    () => rpc("add_comment", () => db.rpc("add_comment", { p_rushee_id: b.rusheeId ?? SOMEONE, p_body: "probe" })),
    ...events.flatMap((e) => [
      () => rpc(`event_tallies ${e.name}`, () => db.rpc("event_tallies", { p_event_id: e.id })),
      () => rpc(`event_participation ${e.name}`, () => db.rpc("event_participation", { p_event_id: e.id })),
      () => rpc(`get_check_in_code ${e.name}`, () => db.rpc("get_check_in_code", { p_event_id: e.id })),
      () => rpc(`door_search ${e.name}`, () => db.rpc("door_search", { p_event_id: e.id, p_query: "a" })),
    ]),
    // Changes a rushee must never be able to make. The revision is impossible, so even a
    // broken permission check would stop at the revision check.
    () => rpc("make_cut", () => db.rpc("make_cut", { p_cut: 1, p_advance: [], p_by_hand: [], p_revision: -999 })),
    () => rpc("release_cut", () => db.rpc("release_cut", { p_cut: 1, p_revision: -999 })),
    () => rpc("open_voting", () => db.rpc("open_voting", { p_event_id: SOMEONE })),
  ]);
  // Storage: the photos bucket is private. A rushee can list nothing and open nobody's file,
  // by download, by a signed link or by the public URL.
  const other = (await photoPaths(w)).find((p) => p.id !== b.rusheeId)?.path;
  const store = db.storage.from("photos");
  const storage = async (label: string, run: () => Promise<boolean>) => {
    const got = await run().catch(() => false);
    s[`storage ${label}`] = got ? "reached" : "refused";
    if (got) leaks.push(`storage: ${label}`);
  };
  await few([
    () => storage("list the bucket", async () => ((await store.list("", { limit: 20 })).data ?? []).length > 0),
    () => storage("list this cycle's folder", async () => ((await store.list(w.cycleId, { limit: 20 })).data ?? []).length > 0),
    ...(other
      ? [
          () => storage("download another rushee's photo", async () => Boolean((await store.download(other)).data)),
          () => storage("sign a link to another rushee's photo", async () => Boolean((await store.createSignedUrl(other, 60)).data?.signedUrl)),
          () => storage("open another rushee's photo by public URL", async () => (await fetch(`${w.local.api}/storage/v1/object/public/photos/${other}`, { signal: AbortSignal.timeout(10_000) })).ok),
        ]
      : []),
  ]);

  // check_in with a code that is never right: the answer may not depend on the cut.
  try {
    const fd = new FormData();
    fd.set("code", "QQQQ");
    fd.set("photo", photoBlob(await photoFor(w.root, b.person.sex, b.person.sort, 3)), "selfie.jpg");
    const r = await b.session.action<{ error?: string }>("checkIn (probe)", w.actions.get("app/portal/actions.ts", "checkIn"), [fd]);
    s["action checkIn wrong code"] = stable(r.value);
  } catch (e) {
    s["action checkIn wrong code"] = e instanceof HttpError ? `HTTP ${e.status}` : String(e);
  }
  const vote = await b.session.post("votes (probe)", "/api/votes", { eventId: events[0]?.id, voter: SOMEONE, votes: [], revision: 0, saveId: SOMEONE });
  s["route /api/votes"] = stable(vote);
  if (vote.status === 200) leaks.push("/api/votes answered a rushee");

  const others = w.bots.filter((x) => x.person.role === "rushee" && x.rusheeId && x !== b).map((x) => x.person.fullName);
  for (const p of ["/portal", "/portal/profile", "/rushees", "/vote", "/door", "/admin/cuts/1", `/rushees/${SOMEONE}`]) {
    const page = await b.session.page("probe page", p);
    s[`page ${p}`] = page.status === 200 ? scrub(page.text) : `${page.status} ${page.location}`;
    // A refused page can answer 200 and redirect from inside the stream. What matters is
    // whether another rushee shows up anywhere in what came back.
    const other = others.find((n) => page.html.includes(n));
    if (other) leaks.push(`page ${p} showed another rushee (${other})`);
  }
  if (!last && Object.values(s).some((v) => /fetch failed|ECONNRESET|HTTP 5\d\d/.test(v))) return s;
  saw(w, b, "probe", { why, keys: Object.keys(s).length, digest: createHash("sha1").update(stable(s)).digest("hex").slice(0, 12), leaks });
  if (leaks.length) problem(w, "Rushee access", `${b.person.fullName} (${why}): ${leaks.join("; ")}`);
  return s;
}

export function compare(w: World, b: Bot, before: Snapshot, after: Snapshot, what: string) {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]);
  saw(w, b, "probe_compare", { what, changed });
  if (changed.length) {
    const k = changed[0];
    problem(w, "Cut before release", `${b.person.fullName} could see a change ${what}: ${changed.join(", ")}`, { before: before[k]?.slice(0, 250), after: after[k]?.slice(0, 250) });
  }
  return changed.length === 0;
}

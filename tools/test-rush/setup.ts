// Setting up a run. The service role is used here only for what no person could do in
// the app: making the admin bot's local account, reserving persona emails, marking their
// profiles as test, and linking each account to its reservation. Everything else, the
// cycle and its events included, is done by the admin bot through the app.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PERSONA_DOMAIN, RUSH_SCHEDULE, STAGE_INFO } from "@/lib/test-cycles/config";
import { fromLocalInput } from "@/lib/time";
import { signIn } from "./auth";
import { planPeople, type Person } from "./plan";
import { did, problem, status, type Bot, type Service, type World } from "./world";

export const ADMIN_BOT_EMAIL = "rush.bot.admin@g.ucla.edu";

async function inBatches<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map((x, j) => fn(x, i + j)))));
  return out;
}
export { inBatches };

// The admin bot is a real admin account on this computer only, because personas can never
// be admins. It works in admin view of the run's cycle, like you do.
export async function ensureAdminBot(svc: Service) {
  const { data: existing } = await svc.from("profiles").select("user_id").eq("email", ADMIN_BOT_EMAIL).maybeSingle();
  let userId = existing?.user_id;
  if (!userId) {
    const { data, error } = await svc.auth.admin.createUser({ email: ADMIN_BOT_EMAIL, email_confirm: true });
    if (error) throw new Error(`admin bot account: ${error.message}`);
    userId = data.user.id;
  }
  await svc.from("profiles").update({ full_name: "Admin Bot (test rush)" }).eq("user_id", userId);
  const { data: member } = await svc.from("members").select("id, role, status").eq("user_id", userId).maybeSingle();
  if (!member) {
    const { error } = await svc.from("members").insert({ user_id: userId, role: "admin", status: "approved", approved_at: new Date().toISOString() });
    if (error) throw new Error(`admin bot member: ${error.message}`);
  } else if (member.role !== "admin" || member.status !== "approved") {
    await svc.from("members").update({ role: "admin", status: "approved", approved_at: new Date().toISOString() }).eq("id", member.id);
  }
  return userId;
}

// ---------------------------------------------------------------------------
// Photos: the demo portraits if this computer has them, else plain colored squares.
// ---------------------------------------------------------------------------

const cache = new Map<string, Buffer>();
export async function photoFor(root: string, sex: "female" | "male", n: number, tint = 0): Promise<Buffer> {
  const key = `${sex}-${n}-${tint}`;
  if (cache.has(key)) return cache.get(key)!;
  const dir = path.join(root, ".seed-cache/photos");
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith(sex === "female" ? "women" : "men")) : [];
  let buf: Buffer;
  if (files.length) {
    const src = readFileSync(path.join(dir, files[n % files.length]));
    buf = tint ? await sharp(src).flop().modulate({ hue: tint * 40 }).jpeg({ quality: 80 }).toBuffer() : src;
  } else {
    const hue = (n * 47 + tint * 90) % 360;
    buf = await sharp({ create: { width: 480, height: 480, channels: 3, background: `hsl(${hue}, 45%, 55%)` } }).jpeg().toBuffer();
  }
  cache.set(key, buf);
  return buf;
}

export const photoBlob = (buf: Buffer) => new Blob([new Uint8Array(buf)], { type: "image/jpeg" });

// ---------------------------------------------------------------------------
// The cycle
// ---------------------------------------------------------------------------

const la = (wall: string) => fromLocalInput(wall)!;

export async function createCycle(w: Omit<World, "cycleId" | "code" | "events" | "bots">): Promise<{ cycleId: string; code: string; events: World["events"] }> {
  const admin = w.admin.session;
  const name = `Rush run ${new Date().toISOString().slice(5, 16).replace("T", " ")} seed ${w.seed}`;
  const config = { rushees: w.sizes.rushees, actives: w.sizes.actives, seed: w.seed, stage: "registration", live_fill: 0, now: la(STAGE_INFO.registration.now), selfies: true, run: w.run.id };
  const created = await admin.q("create test cycle", (db) => db.rpc("create_test_cycle", { p_name: name, p_config: config }));
  if (created.error || !created.data) throw new Error(`create cycle: ${created.error?.message}`);
  const cycleId = created.data.id;
  did(w as World, "admin", "create_cycle", true, { cycleId, name });
  await w.svc.from("test_runs").update({ cycle_id: cycleId, status: "starting" }).eq("id", w.run.id);

  // Admin view of the new cycle, as the Admin button on the Testing screen does.
  const focus = await admin.q("set admin view", (db) => db.rpc("set_test_focus", { p_cycle_id: cycleId }));
  if (focus.error) throw new Error(`admin view: ${focus.error.message}`);

  // A new test cycle opens registration. The admin closes it until rush is set up.
  const cycleAction = w.actions.get("app/admin/cycle/actions.ts", "saveCycle");
  const fd = new FormData();
  fd.set("id", cycleId);
  fd.set("name", name);
  const closed = await admin.action<{ error?: string }>("saveCycle", cycleAction, [{}, fd]);
  if (closed.value?.error) throw new Error(`close registration: ${closed.value.error}`);

  // The rush schedule, through the Cycle screen's event form.
  const { data: events, error } = await admin.q("events", (db) => db.from("events").select("id, round_number, name, voting_enabled, vote_budget").eq("cycle_id", cycleId).order("round_number"));
  if (error || !events) throw new Error(`events: ${error?.message}`);
  const save = w.actions.get("app/admin/cycle/actions.ts", "saveEvent");
  const out: World["events"] = new Map();
  for (const e of events) {
    const plan = RUSH_SCHEDULE[e.round_number];
    const start = new Date(`${plan.start}:00Z`);
    const end = new Date(start.getTime() + plan.minutes * 60_000).toISOString().slice(0, 16);
    const f = new FormData();
    f.set("id", e.id);
    f.set("name", e.name);
    f.set("location", plan.location);
    f.set("starts_at", plan.start);
    f.set("ends_at", end);
    f.set("vote_budget", String(e.vote_budget));
    if (e.voting_enabled) f.set("voting_enabled", "on");
    const r = await admin.action<{ error?: string }>("saveEvent", save, [{}, f]);
    if (r.value?.error) throw new Error(`event ${e.round_number}: ${r.value.error}`);
    out.set(e.round_number, { id: e.id, name: e.name, starts_at: la(plan.start), ends_at: la(end), location: plan.location });
  }
  did(w as World, "admin", "schedule_events", true, { events: events.length });
  return { cycleId, code: cycleId.replace(/-/g, "").slice(0, 6), events: out };
}

// Reserves every persona's email, then each bot signs itself up with a code from Mailpit.
export async function makeBots(w: World, people: Person[] = planPeople(w.seed, w.sizes.rushees, w.sizes.actives)): Promise<Bot[]> {
  const email = (p: Person) => `${p.local}.${w.code}@${PERSONA_DOMAIN}`;
  const { error } = await w.svc.from("test_personas").insert(
    people.map((p) => ({ cycle_id: w.cycleId, email: email(p), kind: p.kind, persona_key: p.key, label: p.label.slice(0, 120), sort: p.sort })),
  );
  if (error) throw new Error(`reserve personas: ${error.message}`);

  let done = 0;
  const bots = await inBatches(people, 12, async (p) => {
    const session = w.newSession(p.local);
    const userId = await signIn(session, w.mail, email(p), { create: true });
    const [link, prof] = await Promise.all([
      w.svc.from("test_personas").update({ user_id: userId }).eq("email", email(p)),
      w.svc.from("profiles").update({ is_test: true }).eq("user_id", userId),
    ]);
    if (link.error || prof.error) throw new Error(`link ${email(p)}: ${(link.error ?? prof.error)!.message}`);
    done++;
    if (done % 20 === 0) await status(w, { happening: `Signing in bots: ${done} of ${people.length}` });
    const bot: Bot = { person: p, email: email(p), userId, session, did: [], saw: [] };
    did(w, bot, "sign_up", true);
    return bot;
  });
  return bots;
}

export async function signInAdminBot(w: Omit<World, "cycleId" | "code" | "events" | "bots" | "admin">, userId: string): Promise<Bot> {
  const session = w.newSession("admin-bot");
  const id = await signIn(session, w.mail, ADMIN_BOT_EMAIL);
  if (id !== userId) problem(w as World, "Setup", "admin bot signed in as someone else");
  const { data: member } = await session.db.from("members").select("id").eq("user_id", id).single();
  const person: Person = {
    key: null, kind: "active", role: "active", sort: -1, local: "admin-bot", fullName: "Admin Bot (test rush)", preferred: null, pronouns: null,
    phone: "", year: "", major: "", sex: "male", browser: false, label: "Admin bot",
  };
  return { person, email: ADMIN_BOT_EMAIL, userId: id, session, memberId: member?.id, did: [], saw: [] };
}

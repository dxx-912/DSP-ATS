// A rushee bot: registers, checks in at events, reads its portal and its email. It acts
// only as itself, through the same server actions and database functions as the app.
import { RELEASED } from "@/lib/status";
import { HttpError, type Session } from "../client";
import { photoBlob, photoFor } from "../setup";
import { did, problem, saw, type Bot, type World } from "../world";
import * as phone from "./browser";

export const WRONG_CODE = "That code is wrong or expired. Check the sign at the door.";
export const NEED_SELFIE = "Take a selfie to check in.";
export const NOT_ON_LIST = "We could not check you in. Ask someone at the door.";

const LABELS = Object.values(RELEASED).map((r) => r.label);
const LABEL_RE = new RegExp(`Your status\\s+(${LABELS.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`);

export const portalStatus = (text: string) => LABEL_RE.exec(text)?.[1] ?? null;

export async function loadRusheeId(b: Bot) {
  const { data } = await b.session.db.from("rushees").select("id").eq("user_id", b.userId).maybeSingle();
  b.rusheeId = data?.id;
  return b.rusheeId;
}

function profileForm(b: Bot, photo: Buffer | null) {
  const p = b.person;
  const fd = new FormData();
  fd.set("fullName", p.fullName);
  fd.set("preferredName", p.preferred ?? "");
  fd.set("pronouns", p.pronouns ?? "");
  fd.set("phone", p.phone);
  fd.set("year", p.year);
  fd.set("major", p.major);
  if (photo) fd.set("photo", photoBlob(photo), "photo.jpg");
  return fd;
}

// Registration, through the "I'm rushing" form. Returns true if they are registered.
export async function register(w: World, b: Bot, { expectOpen = true } = {}): Promise<boolean> {
  const photo = await photoFor(w.root, b.person.sex, b.person.sort);
  if (b.person.browser && expectOpen) {
    const ok = await phone.register(w, b, photo);
    did(w, b, "register", ok, { via: "browser" });
    if (ok) await loadRusheeId(b);
    return ok;
  }
  const ref = w.actions.get("app/welcome/rushee/actions.ts", "registerRushee");
  try {
    const r = await b.session.action<{ error?: string } | undefined>("registerRushee", ref, [{}, profileForm(b, photo)]);
    const ok = Boolean(r.redirect?.startsWith("/portal"));
    did(w, b, "register", ok, { redirect: r.redirect, error: r.value?.error });
    if (ok) await loadRusheeId(b);
    if (expectOpen && !ok) problem(w, "Registration", `${b.person.fullName} could not register while registration was open`, r.value?.error);
    if (!expectOpen) {
      saw(w, b, "registration_refused", { message: r.value?.error ?? null });
      if (ok || r.value?.error !== "Registration is closed right now.") problem(w, "Registration", "Registering after registration closed was not refused with the right message", r.value ?? r.redirect);
    }
    return ok;
  } catch (e) {
    did(w, b, "register", false, { error: String(e) });
    problem(w, "Registration", `${b.person.fullName} registration failed`, String(e));
    return false;
  }
}

// Profile edit, open until Round 3 starts.
export async function editProfile(w: World, b: Bot, expectOpen: boolean) {
  const ref = w.actions.get("app/portal/profile/actions.ts", "updateProfile");
  const fd = profileForm(b, null);
  fd.set("major", expectOpen ? "Business Economics" : "Undeclared");
  const r = await b.session.action<{ error?: string; saved?: boolean }>("updateProfile", ref, [{}, fd]);
  did(w, b, "edit_profile", Boolean(r.value?.saved), { expectOpen, error: r.value?.error });
  if (expectOpen && !r.value?.saved) problem(w, "Registration", `${b.person.fullName} could not edit their profile before Round 3`, r.value);
  if (!expectOpen && (r.value?.saved || r.value?.error !== "Profile edits are closed.")) problem(w, "Registration", "A profile edit after Round 3 started was not refused", r.value);
  if (expectOpen) b.person.major = "Business Economics";
}

export async function readPortal(w: World, b: Bot, why: string) {
  if (b.person.browser) {
    const text = await phone.screen(w, b, "/portal");
    const status = portalStatus(text);
    saw(w, b, "portal", { why, status, text: text.slice(0, 1500) });
    return { status, text };
  }
  const page = await b.session.page("portal", "/portal");
  const status = page.status === 200 ? portalStatus(page.text) : null;
  saw(w, b, "portal", { why, http: page.status, location: page.location, status, text: page.text.slice(0, 1500) });
  return { status, text: page.text };
}

type CheckInAttempt = "normal" | "wrong_code" | "no_selfie" | "database_no_selfie" | "double_tap" | "dropped" | "after_cut";

async function attempt(w: World, s: Session, code: string, photo: Buffer | null, signal?: AbortSignal): Promise<string | null> {
  const ref = w.actions.get("app/portal/actions.ts", "checkIn");
  const fd = new FormData();
  fd.set("code", code);
  if (photo) fd.set("photo", photoBlob(photo), "selfie.jpg");
  const r = await s.action<{ error?: string }>(signal ? "checkIn, signal dropped on purpose" : "checkIn", ref, [fd], { signal });
  return r.value?.error ?? null;
}

function expectMessage(w: World, b: Bot, kind: CheckInAttempt, got: string | null, want: string | null) {
  if (got !== want) problem(w, "Check-in", `${b.person.fullName}: ${kind.replace(/_/g, " ")} check-in said "${got ?? "checked in"}", expected "${want ?? "checked in"}"`);
}

// Checks in at the door, with whatever this bot gets wrong first. Returns true if checked in.
// `sign` reads the code on the sign at the door. An admin can change it at any time.
export type Sign = (fresh?: boolean) => Promise<string>;

export async function checkIn(w: World, b: Bot, round: number, sign: Sign, { invited = true } = {}): Promise<boolean> {
  let code = await sign();
  const quirks = new Set(b.person.rushee?.quirks ?? []);
  const selfie = round <= 3 ? await photoFor(w.root, b.person.sex, b.person.sort, round) : null;
  const rec = (kind: CheckInAttempt, ok: boolean, message: string | null, extra: Record<string, unknown> = {}) =>
    did(w, b, "check_in", ok, { round, attempt: kind, message, ...extra });

  if (b.person.browser) {
    let r = await phone.checkIn(w, b, round, code, selfie, invited);
    if (!r.ok && r.message?.startsWith("That code is wrong") && (await sign(true)) !== code) {
      code = await sign();
      r = await phone.checkIn(w, b, round, code, selfie, invited);
    }
    rec(r.kind as CheckInAttempt, r.ok, r.message, { via: "browser", steps: r.steps });
    if (invited && !r.ok) problem(w, "Check-in", `${b.person.fullName} could not check in to Round ${round} on the phone`, r.message);
    if (!invited && r.ok) problem(w, "Check-in", `${b.person.fullName} checked in to Round ${round} after being cut`);
    return r.ok;
  }

  try {
    if (!invited) {
      const msg = await attempt(w, b.session, code, selfie);
      rec("after_cut", msg === null, msg);
      expectMessage(w, b, "after_cut", msg, NOT_ON_LIST);
      return msg === null;
    }
    if (quirks.has("wrong_code")) {
      const msg = await attempt(w, b.session, code === "ZZZZ" ? "YYYY" : "ZZZZ", selfie);
      rec("wrong_code", false, msg);
      expectMessage(w, b, "wrong_code", msg, WRONG_CODE);
    }
    if (quirks.has("no_selfie") && round <= 3) {
      const msg = await attempt(w, b.session, code, null);
      rec("no_selfie", false, msg);
      expectMessage(w, b, "no_selfie", msg, NEED_SELFIE);
      // And straight to the database function, skipping the app: it must refuse too.
      const direct = await b.session.q("check_in without selfie", (db) => db.rpc("check_in", { p_code: code }));
      rec("database_no_selfie", false, direct.error?.message ?? null);
      if (!direct.error || !/selfie required/i.test(direct.error.message)) problem(w, "Check-in", "The database took a Round 1 to 3 code without a selfie", direct);
    }
    if (quirks.has("drop_connection")) {
      // The signal drops while the request is on its way. It may or may not have landed.
      const ctl = new AbortController();
      setTimeout(() => ctl.abort(), 40);
      const msg = await attempt(w, b.session, code, selfie, ctl.signal).catch(() => "no connection");
      rec("dropped", false, msg);
    }
    if (quirks.has("double_tap")) {
      const [a, c] = await Promise.all([attempt(w, b.session, code, selfie), attempt(w, b.session, code, selfie)]);
      rec("double_tap", a === null && c === null, a ?? c, { replies: [a, c] });
      expectMessage(w, b, "double_tap", a ?? c, null);
      return a === null && c === null;
    }
    let msg = await attempt(w, b.session, code, selfie);
    if (msg === WRONG_CODE && (await sign(true)) !== code) {
      // The sign changed while they were typing. They read it again.
      code = await sign();
      msg = await attempt(w, b.session, code, selfie);
    }
    rec("normal", msg === null, msg);
    expectMessage(w, b, "normal", msg, null);
    return msg === null;
  } catch (e) {
    const message = e instanceof HttpError ? `HTTP ${e.status}` : String(e);
    rec("normal", false, message);
    problem(w, "Check-in", `${b.person.fullName} check-in to Round ${round} failed`, message);
    return false;
  }
}

// What a rushee sees after a check-in: the portal says so.
export async function confirmCheckedIn(w: World, b: Bot, eventName: string) {
  const { text } = await readPortal(w, b, "after check-in");
  const shown = text.includes(`You're checked in to ${eventName}`);
  if (!shown) problem(w, "Check-in", `${b.person.fullName}'s portal does not say they are checked in to ${eventName}`);
  return shown;
}

// A rushee who snoops, on their phone: the gallery, someone else's profile, the vote and door
// screens, the cut screen and their own portal, while a cut is saved but not released. Every
// screen is recorded, and the checks look for anything a rushee may not see.
export async function snoopOnPhone(w: World, b: Bot, someoneElse: string | undefined) {
  const paths = ["/rushees", ...(someoneElse ? [`/rushees/${someoneElse}`] : []), "/vote", "/door", "/admin/cuts/1", "/admin/cuts/2", "/portal"];
  const landed: string[] = [];
  for (const p of paths) {
    await phone.screen(w, b, p);
    landed.push(p);
  }
  saw(w, b, "snoop", { tried: landed });
}

// The "Application update" emails this rushee has in Mailpit.
export async function readEmail(w: World, b: Bot, why: string) {
  const { messages } = await w.mail.search(`to:"${b.email}" subject:"Application update"`, 50);
  saw(w, b, "email", { why, count: messages.length, ids: messages.map((m) => m.ID) });
  return messages.length;
}

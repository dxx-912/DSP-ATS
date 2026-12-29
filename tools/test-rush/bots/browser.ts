// Phone browser bots: Chrome at 390 x 844 with touch, tapping through the real screens.
// Each one is signed in as its own persona with the session it got from its own code.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { TEST_CHROME_ATTR } from "@/lib/test-rush/config";
import { saw, type Bot, type World } from "../world";

const WIDTH = 390;
let browser: Browser | null = null;
const contexts = new Map<string, { context: BrowserContext; page: Page }>();

export async function launch() {
  browser = await chromium.launch({ channel: "chrome", headless: true });
}

export async function close() {
  for (const { context } of contexts.values()) await context.close().catch(() => {});
  contexts.clear();
  await browser?.close().catch(() => {});
  browser = null;
}

async function phoneOf(w: World, b: Bot) {
  let c = contexts.get(b.userId);
  if (!c) {
    if (!browser) throw new Error("The browser is not running");
    const context = await browser.newContext({ baseURL: w.appUrl, viewport: { width: WIDTH, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    context.setDefaultTimeout(15_000);
    context.setDefaultNavigationTimeout(30_000);
    await context.addCookies(b.session.cookies(w.appUrl));
    c = { context, page: await context.newPage() };
    contexts.set(b.userId, c);
  }
  return c;
}

// One person, one phone: what a bot does on its phone happens one thing at a time. A door
// active who also votes finishes one before starting the other.
const queues = new Map<string, Promise<unknown>>();
function onPhone<T>(b: Bot, fn: () => Promise<T>): Promise<T> {
  const next = (queues.get(b.userId) ?? Promise.resolve()).then(fn);
  queues.set(b.userId, next.catch(() => {}));
  return next;
}

// The browser may have refreshed the session. Keep the bot's own requests on the same one.
async function syncCookies(w: World, b: Bot) {
  const c = contexts.get(b.userId);
  if (!c) return;
  for (const k of [...b.session.jar.keys()]) if (k.startsWith("sb-")) b.session.jar.delete(k);
  for (const ck of await c.context.cookies(w.appUrl)) if (ck.name.startsWith("sb-")) b.session.jar.set(ck.name, decodeURIComponent(ck.value));
}

async function timed<T>(w: World, label: string, fn: () => Promise<T>) {
  return w.metrics.time(`phone ${label}`, fn);
}

// What is on the screen, the way a person reads it: rendered text only. Pages the router
// keeps hidden, and the test tool's own bar, are left out.
async function text(page: Page) {
  return page.evaluate((attr) => {
    let t = document.body.innerText;
    for (const el of document.querySelectorAll<HTMLElement>(`[${attr}]`)) {
      const own = el.innerText.trim();
      if (own) t = t.replace(own, "");
    }
    return t.trim();
  }, TEST_CHROME_ATTR);
}

async function record(w: World, b: Bot, page: Page, label: string) {
  const t = await text(page);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  saw(w, b, "screen", { label, path: new URL(page.url()).pathname, text: t.slice(0, 8000), width });
  return t;
}

async function shot(w: World, b: Bot, page: Page, what: string) {
  const dir = path.join(w.root, ".test-rush/shots");
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${w.run.id.slice(0, 8)}-${b.person.local}-${what}.png`), fullPage: true }).catch(() => {});
}

export const screen = (w: World, b: Bot, path: string) => onPhone(b, () => screenNow(w, b, path));
async function screenNow(w: World, b: Bot, path: string) {
  const { page } = await phoneOf(w, b);
  await timed(w, `open ${path.replace(/[0-9a-f-]{36}/g, ":id")}`, () => page.goto(path, { waitUntil: "networkidle" }));
  const t = await record(w, b, page, `open ${path}`);
  await syncCookies(w, b);
  return t;
}

export const register = (w: World, b: Bot, photo: Buffer) => onPhone(b, () => registerNow(w, b, photo));
async function registerNow(w: World, b: Bot, photo: Buffer): Promise<boolean> {
  const { page } = await phoneOf(w, b);
  const p = b.person;
  try {
    await page.goto("/welcome/rushee", { waitUntil: "networkidle" });
    await record(w, b, page, "registration form");
    await page.locator('input[name="photo-picker"]').setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: photo });
    await page.getByText("Preparing photo...").waitFor({ state: "detached" }).catch(() => {});
    await page.locator('input[name="fullName"]').fill(p.fullName);
    if (p.preferred) await page.locator('input[name="preferredName"]').fill(p.preferred);
    if (p.pronouns) await page.locator('input[name="pronouns"]').fill(p.pronouns);
    await page.locator('input[name="phone"]').fill(p.phone);
    await page.locator('select[name="year"]').selectOption(p.year);
    await page.locator('input[name="major"]').fill(p.major);
    await timed(w, "register", async () => {
      await page.getByRole("button", { name: "Register for rush" }).tap();
      await page.waitForURL("**/portal**", { timeout: 45_000 });
    });
    await page.waitForLoadState("networkidle");
    await record(w, b, page, "portal after registering");
    await syncCookies(w, b);
    return true;
  } catch (e) {
    saw(w, b, "screen_error", { step: "register", error: String(e).slice(0, 300), text: (await text(page).catch(() => "")).slice(0, 600) });
    await shot(w, b, page, "register");
    return false;
  }
}

export const requestAccess = (w: World, b: Bot) => onPhone(b, () => requestAccessNow(w, b));
async function requestAccessNow(w: World, b: Bot): Promise<boolean> {
  const { page } = await phoneOf(w, b);
  try {
    await page.goto("/welcome/active", { waitUntil: "networkidle" });
    await page.locator('input[name="fullName"]').fill(b.person.fullName);
    await timed(w, "request access", async () => {
      await page.getByRole("button", { name: "Request access" }).tap();
      await page.waitForURL("**/pending", { timeout: 30_000 });
    });
    await record(w, b, page, "pending");
    await syncCookies(w, b);
    return true;
  } catch (e) {
    saw(w, b, "screen_error", { step: "request access", error: String(e).slice(0, 300) });
    return false;
  }
}

type CheckInResult = { ok: boolean; message: string | null; kind: string; steps: string[] };

export const checkIn = (w: World, b: Bot, round: number, code: string, selfie: Buffer | null, invited: boolean) => onPhone(b, () => checkInNow(w, b, round, code, selfie, invited));
async function checkInNow(w: World, b: Bot, round: number, code: string, selfie: Buffer | null, invited: boolean): Promise<CheckInResult> {
  const { page, context } = await phoneOf(w, b);
  const quirks = new Set(b.person.rushee?.quirks ?? []);
  const steps: string[] = [];
  const result = (ok: boolean, message: string | null, kind: string) => ({ ok, message, kind, steps });
  try {
    await page.goto("/portal", { waitUntil: "networkidle" });
    const card = page.getByRole("heading", { name: /^Check in to / });
    if (!(await card.isVisible())) {
      await record(w, b, page, "portal, no check-in");
      // Someone who was cut sees no check-in at all.
      return result(false, "No check-in on the portal", invited ? "normal" : "after_cut");
    }
    const codeBox = page.getByLabel("Event code");
    const tap = () => page.getByRole("button", { name: /^(Check in|Checking in\.\.\.)$/ }).tap();
    const addSelfie = async () => {
      if (selfie) await page.locator('input[aria-label="Selfie"]').setInputFiles({ name: "selfie.jpg", mimeType: "image/jpeg", buffer: selfie });
      await page.getByText("Preparing...").waitFor({ state: "detached" }).catch(() => {});
    };
    const done = page.getByText(/You.re checked in to/);
    const errorText = page.locator("form p.text-danger, form [role=alert]").first();

    // No selfie first: once a selfie is on the form it stays there.
    if (quirks.has("no_selfie") && selfie) {
      await codeBox.fill(code);
      await tap();
      await page.getByText("Take a selfie to check in.").waitFor();
      steps.push("asked for a selfie");
      await record(w, b, page, "no selfie");
    }
    if (quirks.has("wrong_code")) {
      await codeBox.fill(code === "ZZZZ" ? "YYYY" : "ZZZZ");
      await addSelfie();
      await tap();
      await page.getByText("That code is wrong or expired").waitFor();
      steps.push("wrong code refused");
      await record(w, b, page, "wrong code");
    }
    await codeBox.fill(code);
    await addSelfie();
    const t = performance.now();
    if (quirks.has("double_tap")) {
      await Promise.all([tap(), tap().catch(() => {})]);
      steps.push("tapped twice");
    } else if (quirks.has("drop_connection")) {
      await tap();
      await context.setOffline(true);
      steps.push("signal dropped");
      await Promise.race([done.waitFor({ timeout: 12_000 }), page.getByText("No connection. Try again.").waitFor({ timeout: 12_000 })]).catch(() => {});
      await record(w, b, page, "no signal");
      await context.setOffline(false);
      if (!(await done.isVisible())) {
        steps.push("tapped again");
        await tap();
      }
    } else {
      await tap();
    }
    await Promise.race([done.waitFor({ timeout: 30_000 }), errorText.waitFor({ timeout: 30_000 })]).catch(() => {});
    w.metrics.add("phone check in", performance.now() - t, await done.isVisible());
    const ok = await done.isVisible();
    const message = ok ? null : ((await errorText.textContent().catch(() => null)) ?? "No answer");
    await record(w, b, page, ok ? "checked in" : "check-in failed");
    await syncCookies(w, b);
    return result(ok, message, [...quirks].find((q) => ["wrong_code", "no_selfie", "double_tap", "drop_connection"].includes(q)) ?? "normal");
  } catch (e) {
    await context.setOffline(false).catch(() => {});
    await record(w, b, page, "check-in error").catch(() => "");
    await shot(w, b, page, `check-in-${round}`);
    return result(false, String(e).slice(0, 200), "normal");
  }
}

// Sets this active's votes on the vote screen by tapping + and -, then waits for "Saved".
export const vote = (w: World, b: Bot, target: Record<string, number>, names: Map<string, string>) => onPhone(b, () => voteNow(w, b, target, names));
async function voteNow(w: World, b: Bot, target: Record<string, number>, names: Map<string, string>) {
  const { page } = await phoneOf(w, b);
  await page.goto("/vote", { waitUntil: "networkidle" });
  const board = await page.locator("[data-vote-status]").first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
  if (!board) {
    const t = await record(w, b, page, "vote screen without a ballot");
    await shot(w, b, page, "vote");
    return { phase: "no ballot on screen", used: t.slice(0, 120) };
  }
  // Read the list in one go: it can re-render while it is being read.
  const current = new Map<string, number>(
    await page.$$eval("main [data-rushee]", (rows) =>
      rows.map((r) => [r.getAttribute("data-rushee") ?? "", Number(r.querySelector("[data-count]")?.textContent ?? 0)] as [string, number]),
    ),
  );
  const t = performance.now();
  // Take votes away first, so the budget is never over. A button that will not take a tap
  // (disabled, gone) ends the attempt instead of waiting on it.
  const press = (id: string, name: RegExp) => page.locator(`main [data-rushee="${id}"]`).getByRole("button", { name }).tap({ timeout: 5_000 });
  try {
    for (const [id, n] of current) {
      for (let k = n; k > (target[id] ?? 0); k--) await press(id, /^Take a vote from/);
    }
    for (const [id, want] of Object.entries(target)) {
      if (!current.has(id)) {
        saw(w, b, "screen_error", { step: "vote", error: `${names.get(id) ?? id} is not on the vote screen` });
        continue;
      }
      for (let k = current.get(id) ?? 0; k < want; k++) await press(id, /^Give a vote to/);
    }
  } catch (e) {
    saw(w, b, "screen_error", { step: "vote", error: String(e).slice(0, 300) });
    await shot(w, b, page, "vote-tap");
  }
  // The bar may still say Saved from before. Let it start saving the new taps first.
  await page.locator('[data-vote-status="saving"], [data-vote-status="offline"]').first().waitFor({ timeout: 3_000 }).catch(() => {});
  await page.locator('[data-vote-status="saved"], [data-vote-status="closed"], [data-vote-status="refused"]').first().waitFor({ timeout: 30_000 }).catch(() => {});
  const phase = (await page.locator("[data-vote-status]").first().getAttribute("data-vote-status", { timeout: 5_000 }).catch(() => null)) ?? "unknown";
  w.metrics.add("phone vote", performance.now() - t, phase === "saved");
  const used = (await page.getByText(/\d+ of \d+ votes used/).first().textContent({ timeout: 5_000 }).catch(() => null)) ?? "";
  await record(w, b, page, `vote ${phase}`);
  await syncCookies(w, b);
  return { phase, used };
}

export const doorCheckIn = (w: World, b: Bot, eventName: string, name: string) => onPhone(b, () => doorOne(w, b, eventName, name));

async function doorOne(w: World, b: Bot, eventName: string, name: string): Promise<{ ok: boolean; message: string | null }> {
  const { page } = await phoneOf(w, b);
  try {
    // A new event: the door person opens the Door screen again.
    const title = await page.locator("main h1").first().textContent({ timeout: 1_000 }).catch(() => null);
    if (!page.url().endsWith("/door") || title?.trim() !== eventName) await page.goto("/door", { waitUntil: "networkidle" });
    const search = page.getByPlaceholder("Search by name");
    await search.fill("");
    await search.fill(name);
    const row = page.locator("main:visible li").filter({ hasText: name }).first();
    await row.waitFor({ timeout: 20_000 });
    const button = row.getByRole("button", { name: "Check in" });
    if (await button.isVisible()) {
      const t = performance.now();
      await button.tap();
      await Promise.race([row.getByText("Checked in").waitFor({ timeout: 20_000 }), row.locator("[role=alert]").waitFor({ timeout: 20_000 })]).catch(() => {});
      w.metrics.add("phone door check in", performance.now() - t, true);
    }
    const ok = await row.getByText("Checked in").isVisible();
    const message = ok ? null : ((await row.locator("[role=alert]").textContent({ timeout: 2_000 }).catch(() => null)) ?? "No answer");
    await record(w, b, page, ok ? "door checked in" : "door refused");
    if (!ok) await shot(w, b, page, `door-${name.replace(/\W+/g, "-")}`);
    await syncCookies(w, b);
    return { ok, message };
  } catch (e) {
    await record(w, b, page, "door error").catch(() => "");
    await shot(w, b, page, "door");
    return { ok: false, message: String(e).slice(0, 200) };
  }
}

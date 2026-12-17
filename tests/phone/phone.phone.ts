// The screens actives and rushees use at events, in a real browser at phone size.
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { chromium, type Browser, type Page } from "playwright-core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PASSWORD, createMember, createRushee, openActiveCycle, serviceClient } from "../helpers";

const WIDTH = 390;
// People from earlier runs stay in the database, so names are new each time.
const TAG = randomUUID().slice(0, 6);
const svc = serviceClient();
let browser: Browser;
let cycleId: string;
let events: { id: string; round_number: number; name: string; starts_at: string | null; ends_at: string | null; location: string | null; checkin_open: boolean; checkin_code: string | null }[];
let selfie: Buffer;

type Person = { id: string; email: string };
const people: Record<"admin" | "active" | "door" | "pending", Awaited<ReturnType<typeof createMember>>> = {} as never;
let rushee: Awaited<ReturnType<typeof createRushee>>;

// A phone signed in as this person.
async function phone(who: Person): Promise<Page> {
  const jar = new Map<string, string>();
  const client = createServerClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_PUBLISHABLE_KEY!, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (all) => all.forEach((c) => jar.set(c.name, c.value)) },
  });
  const { error } = await client.auth.signInWithPassword({ email: who.email, password: PASSWORD });
  if (error) throw error;
  const context = await browser.newContext({ baseURL: process.env.PHONE_TEST_URL, viewport: { width: WIDTH, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: process.env.PHONE_TEST_URL! })));
  context.setDefaultTimeout(15_000);
  return context.newPage();
}
const round = (n: number) => events.find((e) => e.round_number === n)!;
const main = (p: Page) => p.locator("main:visible");

async function openCheckIn(n: number) {
  await svc.from("events").update({ checkin_open: false }).eq("cycle_id", cycleId);
  await svc.from("events").update({ checkin_open: true, checkin_code: "PHONE2" }).eq("id", round(n).id);
}
async function newRushee(name: string) {
  const r = await createRushee();
  await svc.from("profiles").update({ full_name: name, preferred_name: null }).eq("user_id", r.id);
  return r;
}

beforeAll(async () => {
  cycleId = (await openActiveCycle()).id;
  events = (await svc.from("events").select("id, round_number, name, starts_at, ends_at, location, checkin_open, checkin_code").eq("cycle_id", cycleId)).data!;
  // The second night of rush: Round 2 is on now.
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  for (const [n, h] of [[1, -24], [2, -1], [3, 48], [4, 72], [5, 96]]) {
    await svc.from("events").update({ starts_at: at(h), ends_at: at(h + 2) }).eq("id", round(n).id);
  }
  [people.admin, people.active, people.door, people.pending, rushee] = await Promise.all([
    createMember("admin", "approved"),
    createMember("active", "approved"),
    createMember("active", "approved"),
    createMember("active", "pending"),
    createRushee(),
  ]);
  await svc.from("door_actives").insert({ cycle_id: cycleId, member_id: people.door.member.id });
  selfie = await sharp({ create: { width: 1600, height: 2000, channels: 3, background: "#7a5" } }).jpeg().toBuffer();
  browser = await chromium.launch({ channel: "chrome", headless: true });
});

// Put the shared cycle back the way it was.
afterAll(async () => {
  await browser?.close();
  for (const { id, starts_at, ends_at, location, checkin_open, checkin_code } of events ?? []) {
    await svc.from("events").update({ starts_at, ends_at, location, checkin_open, checkin_code }).eq("id", id);
  }
});

describe("screens fit a phone", () => {
  it("no screen is wider than the phone", async () => {
    await openCheckIn(2);
    const screens: [Person, string[]][] = [
      [people.admin, ["/home", "/rushees", `/rushees/${rushee.rushee.id}`, "/admin/cycle", "/admin/check-in", "/admin/members", "/admin/test-cycles"]],
      [people.door, ["/home", "/door"]],
      [rushee, ["/portal", "/portal/profile"]],
    ];
    const widths: Record<string, number> = {};
    for (const [who, paths] of screens) {
      const p = await phone(who);
      for (const path of paths) {
        await p.goto(path);
        await main(p).locator("h1, h2").first().waitFor();
        await p.waitForLoadState("networkidle");
        // Open everything that folds out, so wide forms inside count too.
        await p.evaluate(() => document.querySelectorAll("main details").forEach((d) => d.setAttribute("open", "")));
        widths[path] = await p.evaluate(() => document.documentElement.scrollWidth);
        expect(new URL(p.url()).pathname, "not redirected").toBe(path);
      }
      await p.context().close();
    }
    expect(Object.entries(widths).filter(([, w]) => w > WIDTH)).toEqual([]);
  });

  it("the Cycle screen can be used by tapping", async () => {
    const p = await phone(people.admin);
    await p.goto(`/admin/cycle?id=${cycleId}`);
    const card = main(p).locator("details", { hasText: round(4).name }).first();
    await card.locator("summary").tap();
    await card.locator("[name=location]").fill("Phone Hall");
    await card.getByRole("button", { name: "Save event" }).tap();
    await card.getByText("Saved", { exact: true }).waitFor();
    expect((await svc.from("events").select("location").eq("id", round(4).id).single()).data!.location).toBe("Phone Hall");

    // The registration switch, which taps used to miss. Off, then on again.
    for (const open of [false, true]) {
      const settings = main(p).locator("form", { has: p.locator("[name=registration_open]") });
      await settings.getByText("Registration open", { exact: true }).tap();
      await settings.getByRole("button", { name: "Save" }).tap();
      await expect.poll(async () => (await svc.from("cycles").select("registration_open").eq("id", cycleId).single()).data!.registration_open).toBe(open);
      await settings.getByText("Saved", { exact: true }).waitFor();
      await p.reload();
    }
    await p.context().close();
  });
});

describe("check-in", () => {
  it("Round 2 asks for the selfie, then says checked in", async () => {
    await openCheckIn(2);
    const me = await newRushee("Selfie Taker");
    const p = await phone(me);
    await p.goto("/portal");
    const tap = () => main(p).getByRole("button", { name: "Check in", exact: true }).tap();
    await main(p).getByLabel("Event code").fill("phone2");
    await tap();
    await main(p).getByText("Take a selfie to check in.").waitFor();
    expect(await main(p).getByLabel("Selfie", { exact: true }).getAttribute("capture")).toBe("user");
    await main(p).getByLabel("Selfie", { exact: true }).setInputFiles({ name: "IMG_1.jpg", mimeType: "image/jpeg", buffer: selfie });
    await main(p).getByRole("button", { name: /Retake selfie/ }).waitFor();

    // A wrong code keeps the selfie, so fixing the code is enough.
    await main(p).getByLabel("Event code").fill("WRONG2");
    await tap();
    await main(p).getByText(/wrong or expired/).waitFor();
    await main(p).getByLabel("Event code").fill("PHONE2");
    await tap();
    await main(p).getByText(`You're checked in to ${round(2).name}`).waitFor();

    const { data } = await svc.from("check_ins").select("method, photo_path").eq("event_id", round(2).id).eq("rushee_id", me.rushee.id).single();
    expect(data!.method).toBe("self");
    expect(data!.photo_path).toMatch(/\/checkin-2-[a-z0-9]+\.jpg$/);
    // The refused attempt left nothing behind: one selfie and its small copy.
    const { data: files } = await svc.storage.from("photos").list(`${cycleId}/${me.rushee.id}`);
    expect(files!.filter((f) => f.name.startsWith("checkin-"))).toHaveLength(2);
    await p.context().close();
  });

  it("Round 4 takes the code only", async () => {
    await openCheckIn(4);
    const me = await newRushee("Code Only");
    await svc.from("rushee_releases").update({ released_round: 4, released_status: "invited_next_round" }).eq("rushee_id", me.rushee.id);
    const p = await phone(me);
    await p.goto("/portal");
    await main(p).getByLabel("Event code").fill("PHONE2");
    expect(await main(p).getByRole("button", { name: /selfie/i }).count()).toBe(0);
    await main(p).getByRole("button", { name: "Check in", exact: true }).tap();
    await main(p).getByText(`You're checked in to ${round(4).name}`).waitFor();
    await p.context().close();
  });
});

describe("door", () => {
  it("a door active checks someone in by name, and gets one message when they cannot", async () => {
    await openCheckIn(2);
    const ok = await newRushee(`Doorlist Allowed ${TAG}`);
    const no = await newRushee(`Doorlist Refused ${TAG}`);
    await svc.from("rushee_releases").update({ released_status: "not_moving_forward" }).eq("rushee_id", no.rushee.id);
    const p = await phone(people.door);
    await p.goto("/home");
    await p.getByRole("navigation", { name: "Main" }).locator("visible=true").getByRole("link", { name: "Door" }).tap();
    await main(p).getByPlaceholder("Search by name").fill(TAG);
    const row = (name: string) => main(p).locator("li", { hasText: name });
    await row(`Doorlist Refused ${TAG}`).getByRole("button", { name: "Check in" }).tap();
    await row(`Doorlist Refused ${TAG}`).getByText("Not on the list for this event", { exact: true }).waitFor();
    await row(`Doorlist Allowed ${TAG}`).getByRole("button", { name: "Check in" }).tap();
    await row(`Doorlist Allowed ${TAG}`).getByText("Checked in", { exact: true }).waitFor();
    const { data } = await svc.from("check_ins").select("rushee_id, method, checked_in_by").eq("event_id", round(2).id).in("rushee_id", [ok.rushee.id, no.rushee.id]);
    expect(data).toEqual([{ rushee_id: ok.rushee.id, method: "manual", checked_in_by: people.door.member.id }]);
    await main(p).getByPlaceholder("Search by name").fill("zzzz nobody");
    await main(p).getByText("Not on the list for this event", { exact: true }).waitFor();
    await p.context().close();
  });

  it("an admin picks a door active, who then gets the Door tab", async () => {
    await openCheckIn(2);
    const helper = await createMember("active", "approved");
    await svc.from("profiles").update({ full_name: `Helper ${helper.id.slice(0, 6)}` }).eq("user_id", helper.id);
    const h = await phone(helper);
    await h.goto("/door");
    await h.waitForURL("**/home");
    const p = await phone(people.admin);
    await p.goto("/admin/check-in");
    await main(p).getByLabel("Choose an active").selectOption({ label: `Helper ${helper.id.slice(0, 6)}` });
    await main(p).getByRole("button", { name: "Add", exact: true }).tap();
    await main(p).getByRole("button", { name: `Remove Helper ${helper.id.slice(0, 6)} from the door` }).waitFor();
    expect(await main(p).locator("li", { hasText: round(5).name }).count(), "no check-in for Bid Interviews").toBe(0);
    await h.goto("/door");
    await main(h).getByPlaceholder("Search by name").waitFor();
    await p.context().close();
    await h.context().close();
  });
});

describe("gallery and profile", () => {
  it("shows this round's people, the event selfie first and small, and opens one page with everything", async () => {
    await openCheckIn(2);
    const [here, notHere, cut] = [await newRushee(`Gallery Here ${TAG}`), await newRushee(`Gallery Absent ${TAG}`), await newRushee(`Gallery Cut ${TAG}`)];
    const { photoFiles, putPhoto } = await import("@/lib/photo-files");
    const put = async (r: typeof here, name: string) => {
      const path = `${cycleId}/${r.rushee.id}/${name}.jpg`;
      expect(await putPhoto(svc.storage, path, await photoFiles(selfie))).toBeNull();
      return path;
    };
    for (const r of [here, notHere, cut]) await svc.from("rushees").update({ registration_photo_path: await put(r, "registration-a") }).eq("id", r.rushee.id);
    for (const n of [1, 2]) await svc.from("check_ins").insert({ event_id: round(n).id, rushee_id: here.rushee.id, method: "self", photo_path: await put(here, `checkin-${n}-a`) });
    await svc.from("rushee_pipeline").update({ internal_status: "cut", cut_after_round: 1 }).eq("rushee_id", cut.rushee.id);

    const p = await phone(people.active);
    await p.goto("/rushees");
    const item = (name: string) => main(p).locator("[data-gallery] li", { hasText: name });
    await main(p).getByPlaceholder("Search by name or major").fill(TAG);
    const src = async (name: string) => new URL((await item(name).locator("img").getAttribute("src"))!).pathname;
    expect(await src(`Gallery Here ${TAG}`)).toContain(`${here.rushee.id}/checkin-2-a-sm.webp`);
    expect(await src(`Gallery Absent ${TAG}`)).toContain(`${notHere.rushee.id}/registration-a-sm.webp`);
    expect(await main(p).locator(`a[href="/rushees/${cut.rushee.id}"]`).count()).toBe(0);
    const all = await main(p).locator("[data-gallery] img").evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
    expect(all.filter((u) => u.includes(here.rushee.id) && !u.includes("-sm.webp"))).toEqual([]);

    await main(p).locator(`a[href="/rushees/${here.rushee.id}"]`).tap();
    await p.waitForURL(`**/rushees/${here.rushee.id}`);
    await main(p).getByRole("heading", { name: `Gallery Here ${TAG}` }).waitFor();
    const text = await main(p).innerText();
    for (const part of ["Second year", "Economics", "they/them", "In pipeline", "(310) 555-0100", here.email, "Registration", round(1).name, round(2).name, "Checked in"]) expect(text).toContain(part);
    expect(await main(p).locator("ul img").count(), "two selfies and the registration photo").toBe(3);
    await p.context().close();
  });

  it("rushees and pending actives cannot open the gallery, a profile or the door", async () => {
    for (const [who, home] of [[rushee, "/portal"], [people.pending, "/pending"]] as const) {
      const p = await phone(who);
      for (const path of ["/rushees", `/rushees/${rushee.rushee.id}`, "/door", "/admin/check-in"]) {
        await p.goto(path);
        await p.waitForURL(`**${home}`);
      }
      await p.context().close();
    }
  });
});

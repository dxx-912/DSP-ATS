// Voting through release on phones, in a test cycle of its own. The steps follow each
// other like a real night, so the tests run in order.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMember, createTestCycle, personas, runSql, serviceClient, type Persona } from "../helpers";
import { WIDTH, closeBrowser, main, openBrowser, phone } from "./browser";

const svc = serviceClient();
let admin: Awaited<ReturnType<typeof createMember>>;
let cycleId: string;
let actives: Persona[];
let rushees: Persona[];
let event: Record<number, { id: string; name: string }>;
const names = new Map<string, string>();

const fits = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(WIDTH);
const row = (p: Page, r: Persona) => main(p).locator(`[data-rushee="${r.rusheeId}"]`);
const give = (p: Page, r: Persona) => row(p, r).getByRole("button", { name: /^Give a vote/ }).tap();
const status = (p: Page, phase: string) => p.locator(`[data-vote-status="${phase}"]:visible`).waitFor();
const storedVotes = async (p: Persona, round: number) =>
  Object.fromEntries((await svc.from("votes").select("rushee_id, count").eq("event_id", event[round].id).eq("voter_member_id", p.memberId!)).data!.map((v) => [v.rushee_id, v.count]));

beforeAll(async () => {
  admin = await createMember("admin", "approved");
  cycleId = await createTestCycle(admin, { stage: "registration", rushees: 14, actives: 6 });
  [actives, rushees] = [await personas(cycleId, "active"), await personas(cycleId, "rushee")];
  event = Object.fromEntries((await svc.from("events").select("id, round_number, name").eq("cycle_id", cycleId)).data!.map((e) => [e.round_number, e]));
  const { data } = await svc.from("rushees").select("id, profiles(full_name)").eq("cycle_id", cycleId);
  for (const r of data!) names.set(r.id, r.profiles!.full_name!);
  const { error } = await svc.from("check_ins").insert(rushees.slice(0, 10).map((r) => ({ event_id: event[1].id, rushee_id: r.rusheeId!, method: "manual" as const })));
  if (error) throw error;
  await openBrowser();
}, 180_000);

afterAll(async () => {
  await closeBrowser();
  if (cycleId) await admin.client.rpc("delete_test_cycle", { p_cycle_id: cycleId });
});

describe("voting night", () => {
  it("an admin opens Round 1, and an active votes and sees it saved", async () => {
    const a = await phone(admin);
    await a.goto("/admin/rounds");
    const card = main(a).locator('[data-round="1"]');
    await card.getByRole("button", { name: "Open voting" }).tap();
    await card.getByRole("button", { name: "Yes, open voting" }).tap();
    await card.getByText(/0 of 6 actives have voted/).waitFor();
    await fits(a);
    await a.context().close();

    const p = await phone(actives[0]);
    await p.goto("/home");
    await main(p).getByRole("link", { name: "Vote, 3 left" }).tap();
    await p.waitForURL("**/vote");
    expect(await row(p, rushees[12]).count(), "not checked in").toBe(0);
    await give(p, rushees[0]);
    await give(p, rushees[0]);
    await give(p, rushees[1]);
    await status(p, "saved");
    await p.getByText("3 of 3 votes used").waitFor();
    expect(await row(p, rushees[2]).getByRole("button", { name: /^Give a vote/ }).isDisabled()).toBe(true);
    expect(await storedVotes(actives[0], 1)).toEqual({ [rushees[0].rusheeId!]: 2, [rushees[1].rusheeId!]: 1 });
    await fits(p);
    await p.reload();
    await row(p, rushees[0]).locator("[data-count]").getByText("2").waitFor();
    await p.context().close();
  });

  it("with no signal it says not saved, and saves when the signal is back", async () => {
    const p = await phone(actives[1]);
    await p.goto("/vote");
    await row(p, rushees[3]).waitFor();
    await p.context().setOffline(true);
    await give(p, rushees[3]);
    await status(p, "offline");
    await p.getByText("Not saved. No connection, trying again.").waitFor();
    expect(await storedVotes(actives[1], 1)).toEqual({});
    await fits(p);
    await p.context().setOffline(false);
    await status(p, "saved");
    expect(await storedVotes(actives[1], 1)).toEqual({ [rushees[3].rusheeId!]: 1 });
    await p.context().close();
  });

  it("a save whose reply is lost is sent again and counts once, even after leaving the page", async () => {
    const p = await phone(actives[2]);
    let lost = 0;
    await p.route("**/api/votes", async (route) => {
      if (lost++ > 0) return route.continue();
      await route.fetch(); // it reaches the server
      await route.abort();
    });
    await p.goto("/vote");
    await give(p, rushees[4]);
    await status(p, "offline");
    await p.getByRole("navigation", { name: "Main" }).locator("visible=true").getByRole("link", { name: "Rushees" }).tap();
    await p.waitForURL("**/rushees");
    await expect.poll(() => lost, { timeout: 10_000 }).toBeGreaterThan(1);
    await p.getByRole("navigation", { name: "Main" }).locator("visible=true").getByRole("link", { name: "Vote" }).tap();
    await status(p, "saved");
    expect(await storedVotes(actives[2], 1)).toEqual({ [rushees[4].rusheeId!]: 1 });
    await p.context().close();
  });

  it("an admin undoes a check-in after confirming, and the voter gets the vote back", async () => {
    const voter = await phone(actives[1]);
    await voter.goto("/vote");
    await status(voter, "saved");
    await row(voter, rushees[3]).locator("[data-count]").waitFor();

    const a = await phone(admin);
    await a.goto(`/rushees/${rushees[3].rusheeId}`);
    const name = names.get(rushees[3].rusheeId!)!;
    await main(a).getByRole("button", { name: `Undo check-in for ${name}` }).tap();
    await main(a).getByText(/Any votes for them this round go back/).waitFor();
    const checkedIn = async () => (await svc.from("check_ins").select("id").eq("event_id", event[1].id).eq("rushee_id", rushees[3].rusheeId!)).data!.length;
    expect(await checkedIn(), "nothing happens before the confirm").toBe(1);
    await fits(a);
    await main(a).getByRole("button", { name: "Undo check-in", exact: true }).tap();
    await expect.poll(checkedIn).toBe(0);
    expect(await storedVotes(actives[1], 1)).toEqual({});
    await a.context().close();

    // The voter's phone still shows the old ballot. The next tap puts that right.
    await give(voter, rushees[5]);
    await voter.getByText(/Your votes changed since you last saved/).waitFor();
    await give(voter, rushees[5]);
    await status(voter, "saved");
    expect(await storedVotes(actives[1], 1)).toEqual({ [rushees[5].rusheeId!]: 1 });
    await voter.context().close();
  });

  it("closing takes a confirm, then everyone sees totals and an unsaved vote is not shown as counted", async () => {
    const p = await phone(actives[0]);
    await p.goto("/vote");
    await status(p, "saved");
    const a = await phone(admin);
    await a.goto("/admin/rounds");
    const card = main(a).locator('[data-round="1"]');
    await card.getByRole("button", { name: "Close voting" }).tap();
    await card.getByText(/cannot be opened again/).waitFor();
    await card.getByRole("button", { name: "Yes, close voting" }).tap();
    await card.getByText("Voting closed").waitFor();

    await row(p, rushees[1]).getByRole("button", { name: /^Take a vote/ }).tap();
    await p.getByText(/Voting closed before your last change was saved/).waitFor();
    await row(p, rushees[1]).locator("[data-count]").getByText("1").waitFor();
    await p.reload();
    await main(p).getByRole("heading", { name: "Vote totals" }).waitFor();
    await main(p).locator("li", { hasText: names.get(rushees[0].rusheeId!)! }).getByText("You gave 2").waitFor();
    await fits(p);
    await Promise.all([a.context().close(), p.context().close()]);
  });
});

const portal = async (p: Page) => {
  await p.goto("/portal");
  await main(p).getByText("Your status").waitFor();
  return main(p).innerText();
};
// Moves this cycle's simulated clock, which the portal reads.
const clock = (at: string) => runSql("update public.cycles set test_config = test_config || jsonb_build_object('now', $2::text) where id = $1", [cycleId, new Date(at).toISOString()]);
// Closes a round with these votes, as if the night had happened.
async function pastRound(n: number, scores: [Persona, number][]) {
  for (const [r] of scores) await svc.from("check_ins").upsert({ event_id: event[n].id, rushee_id: r.rusheeId!, method: "manual" }, { onConflict: "event_id,rushee_id" });
  for (const [r, count] of scores) if (count) await svc.from("votes").insert({ event_id: event[n].id, voter_member_id: actives[n].memberId!, rushee_id: r.rusheeId!, count });
  await runSql("update public.events set voting_state = 'closed' where id = $1", [event[n].id]);
}
const choose = (p: Page, r: Persona, to: "In" | "Out") => row(p, r).getByRole("button", { name: new RegExp(`^${to}:`) }).tap();
const mailFor = async (r: Persona) =>
  ((await (await fetch(`${process.env.TEST_MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${r.email}" subject:"Application update"`)}`)).json()) as { messages: unknown[] }).messages.length;

describe("cut and release", () => {
  let stays: Page;
  let goes: Page;
  let before: string[];

  afterAll(async () => {
    await stays?.context().close();
    await goes?.context().close();
  });

  it("Cut 1: the admin settles the tie by hand, and rushees see no change", async () => {
    // Round 1 so far: rushee 0 has 2, rushees 1, 4 and 5 have 1. Round 2 adds to that.
    await runSql("delete from public.votes where event_id = $1", [event[1].id]);
    await svc.from("votes").insert([[rushees[0], 3], [rushees[1], 2], [rushees[2], 1]].map(([r, count]) => ({ event_id: event[1].id, voter_member_id: actives[0].memberId!, rushee_id: (r as Persona).rusheeId!, count: count as number })));
    await pastRound(2, [[rushees[0], 1], [rushees[2], 1], [rushees[6], 0]]);
    await clock("2027-01-13T10:00-08:00"); // the morning after Round 2
    [stays, goes] = [await phone(rushees[0]), await phone(rushees[9])];
    before = [await portal(stays), await portal(goes)];
    expect(before[0]).toContain("Registered");

    const a = await phone(admin);
    await a.goto("/admin/rounds");
    await main(a).locator('[data-cut="1"]').getByRole("link", { name: "Make the cut" }).tap();
    await a.waitForURL("**/admin/cuts/1");
    await main(a).getByText("R1: 3 · R2: 1").waitFor();
    await main(a).getByLabel("How many move on").fill("2"); // scores 4, 2, 2, 0...
    await main(a).getByText("2 people are tied at 2 votes").waitFor();
    expect(await main(a).getByRole("button", { name: "Settle the tie first" }).isDisabled()).toBe(true);
    await choose(a, rushees[1], "In");
    expect(await main(a).getByRole("button", { name: "Settle the tie first" }).isDisabled()).toBe(true);
    await choose(a, rushees[2], "Out");
    await fits(a);
    await main(a).getByRole("button", { name: "Save the cut" }).tap();
    await main(a).getByRole("button", { name: "Yes, save the cut" }).tap();
    await a.waitForURL("**/admin/cuts/1/release");
    await main(a).getByText("Nothing has been released yet", { exact: false }).waitFor();
    expect([await portal(stays), await portal(goes)], "after the cut").toEqual(before);

    // Change it: rushee 2 is in after all.
    await a.goto("/admin/cuts/1");
    await choose(a, rushees[2], "In");
    await main(a).getByText("3 move on, 11 do not").waitFor();
    await main(a).getByRole("button", { name: "Save the cut" }).tap();
    await main(a).getByRole("button", { name: "Yes, save the cut" }).tap();
    await a.waitForURL("**/admin/cuts/1/release");
    expect([await portal(stays), await portal(goes)], "after changing it").toEqual(before);
    expect(await mailFor(rushees[0])).toBe(0);
    await a.context().close();
  });

  it("the release shows who will see what, then updates portals and emails everyone once", async () => {
    const a = await phone(admin);
    await a.goto("/admin/cuts/1/release");
    await main(a).locator('[data-preview="in"]').getByText(event[3].name).waitFor();
    const shown = await main(a).innerText();
    for (const part of ["You're invited to the next round", "Thank you for rushing", "All 14 people get this same email", "Application update"]) expect(shown).toContain(part);
    await fits(a);
    await main(a).getByRole("button", { name: "Release Cut 1" }).tap();
    expect([await portal(stays), await portal(goes)], "before the confirm").toEqual(before);
    await main(a).getByRole("button", { name: "Yes, release now" }).tap();
    await main(a).getByText("14 of 14 sent").waitFor({ timeout: 30_000 });
    await a.context().close();

    expect(await portal(stays)).toContain("You're invited to the next round");
    await main(stays).getByRole("heading", { name: event[3].name }).waitFor();
    const no = await portal(goes);
    expect(no).toContain("Thank you for rushing");
    for (const word of [event[3].name, "Next up", "Event code", "vote", "Your application"]) expect(no, word).not.toContain(word);
    for (const r of rushees) expect(await mailFor(r), r.email).toBe(1);
  });

  it("Cut 2: the release shows Aftermath and the open application together, and only to people moving on", async () => {
    await pastRound(3, [[rushees[0], 3], [rushees[1], 1], [rushees[2], 0]]);
    await clock("2027-01-14T10:00-08:00"); // the morning after Round 3
    const a = await phone(admin);
    await a.goto("/admin/cuts/2");
    await main(a).locator("[data-rushee]").first().waitFor();
    expect(await main(a).locator("[data-rushee]").count()).toBe(3);
    await main(a).getByText("R1: 3 · R2: 1 · R3: 3").waitFor();
    await main(a).getByLabel("How many move on").fill("1");
    await main(a).getByRole("button", { name: "Save the cut" }).tap();
    await main(a).getByRole("button", { name: "Yes, save the cut" }).tap();
    await a.waitForURL("**/admin/cuts/2/release");
    expect(await portal(stays)).not.toContain("Your application");
    await main(a).getByRole("button", { name: "Release Cut 2" }).tap();
    await main(a).getByRole("button", { name: "Yes, release now" }).tap();
    await main(a).getByText("3 of 3 sent").waitFor({ timeout: 30_000 });
    await a.goto("/admin/rounds");
    await main(a).locator('[data-cut="2"]').getByText("Released").waitFor();
    await fits(a);
    await a.context().close();

    const yes = await portal(stays);
    for (const part of ["You're moving on", event[4].name, "Your application", "The form is coming soon"]) expect(yes).toContain(part);
    expect(yes).toContain((await svc.from("events").select("location").eq("id", event[4].id).single()).data!.location!);
    await fits(stays);
    const p = await phone(rushees[1]);
    const out = await portal(p);
    expect(out).toContain("Thank you for rushing");
    expect(out).not.toContain("Your application");
    expect(out).not.toContain(event[4].name);
    await p.context().close();
    expect([await mailFor(rushees[0]), await mailFor(rushees[1]), await mailFor(rushees[9])]).toEqual([2, 2, 1]);
  });
});

// Voting through release on phones, in a test cycle of its own. The steps follow each
// other like a real night, so the tests run in order.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMember, createTestCycle, personas, serviceClient, type Persona } from "../helpers";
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

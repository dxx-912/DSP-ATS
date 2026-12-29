// Admin view of a test cycle follows the account, so every browser has to say so.
import { afterAll, beforeAll, expect, it } from "vitest";
import { createMember, createTestCycle, latestOtpCode, openActiveCycle, runSql, serviceClient } from "../helpers";
import { closeBrowser, openBrowser, phone } from "./browser";

let admin: Awaited<ReturnType<typeof createMember>>;
let testId: string;
let testName: string;
const viewOn = async () => expect((await admin.client.rpc("set_test_focus", { p_cycle_id: testId })).error).toBeNull();
const inTest = async () => (await admin.client.rpc("my_cycle_id")).data === testId;

beforeAll(async () => {
  await openActiveCycle();
  admin = await createMember("admin", "approved");
  testId = await createTestCycle(admin, { stage: "registration", rushees: 12, actives: 6 });
  testName = (await serviceClient().from("cycles").select("name").eq("id", testId).single()).data!.name;
  await openBrowser();
});

afterAll(async () => {
  await closeBrowser();
  if (testId) await admin.client.rpc("delete_test_cycle", { p_cycle_id: testId });
});

const banner = (p: Awaited<ReturnType<typeof phone>>) => p.locator("[data-test-chrome]", { hasText: "Exit testing" });

it("the banner shows in a browser that never turned admin view on, and exits", async () => {
  await viewOn();
  const p = await phone(admin);
  await p.goto("/home");
  await banner(p).getByText(testName).waitFor();
  await banner(p).getByRole("button", { name: "Exit testing" }).click();
  await p.waitForURL(/test-cycles/);
  await banner(p).waitFor({ state: "detached" });
  expect(await inTest()).toBe(false);
  await p.context().close();
});

it("the Testing screen has its own Exit testing button", async () => {
  await viewOn();
  const p = await phone(admin);
  await p.goto("/admin/test-cycles");
  await p.locator("main").getByRole("button", { name: "Exit testing" }).click();
  await banner(p).waitFor({ state: "detached" });
  expect(await inTest()).toBe(false);
  await p.context().close();
});

it("an open tab notices when admin view starts and when it runs out", async () => {
  const p = await phone(admin);
  await p.goto("/home");
  await p.locator("main h1").first().waitFor();
  expect(await banner(p).count()).toBe(0);
  await viewOn();
  await p.locator('a[href="/rushees"]:visible').first().click();
  await banner(p).waitFor();
  await runSql("update private.admin_test_focus set created_at = now() - interval '13 hours' where user_id = $1", [admin.id]);
  await p.locator('a[href="/home"]:visible').first().click();
  await banner(p).waitFor({ state: "detached" });
  await p.context().close();
});

it("signing in again starts in the real cycle", async () => {
  await viewOn();
  const p = await phone(null);
  await p.goto("/login");
  await p.getByLabel("UCLA email").fill(admin.email);
  await p.getByRole("button", { name: "Send code" }).click();
  await p.getByLabel("6 digit code").waitFor();
  await p.getByLabel("6 digit code").fill(await latestOtpCode(admin.email));
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.waitForURL(/\/home/);
  expect(await banner(p).count()).toBe(0);
  expect(await inTest()).toBe(false);
  await p.context().close();
});

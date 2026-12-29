// A phone sized Chrome, signed in as a given person.
import { createServerClient } from "@supabase/ssr";
import { chromium, type Browser, type Page } from "playwright-core";
import { PASSWORD } from "../helpers";

export const WIDTH = 390;
export type Person = { id: string; email: string };

let browser: Browser | undefined;
export const openBrowser = async () => void (browser = await chromium.launch({ channel: "chrome", headless: true }));
export const closeBrowser = async () => void (await browser?.close());

// Next keeps pages you have left in the document, hidden. Look at the visible one.
export const main = (p: Page) => p.locator("main:visible");

// A phone signed in as this person, or signed out.
export async function phone(who: Person | null): Promise<Page> {
  const jar = new Map<string, string>();
  const client = createServerClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_PUBLISHABLE_KEY!, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (all) => all.forEach((c) => jar.set(c.name, c.value)) },
  });
  const { error } = who ? await client.auth.signInWithPassword({ email: who.email, password: PASSWORD }) : { error: null };
  if (error) throw error;
  const context = await browser!.newContext({ baseURL: process.env.PHONE_TEST_URL, viewport: { width: WIDTH, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: process.env.PHONE_TEST_URL! })));
  context.setDefaultTimeout(15_000);
  return context.newPage();
}

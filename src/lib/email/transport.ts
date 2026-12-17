import "server-only";
import { SUPABASE_URL } from "@/lib/env";

// Sends one email and says what became of it. The database decides where email may go:
//   local Supabase   Mailpit on this computer, never a real inbox
//   anything else    Resend, and only to UCLA addresses, so never to a test persona

export type Outcome =
  | { outcome: "sent"; providerId: string | null }
  // Certainly not sent. `stop` means every other email would fail the same way.
  | { outcome: "rejected"; error: string; stop?: boolean }
  // No clear answer. It may have been sent, so it is only tried again with the same key.
  | { outcome: "unsure"; error: string; stop?: boolean };

const LOCAL_HOSTS = ["127.0.0.1", "localhost"];
const isLocalUrl = (url: string | undefined) => Boolean(url && URL.canParse(url) && LOCAL_HOSTS.includes(new URL(url).hostname));
export const emailIsLocal = () => isLocalUrl(SUPABASE_URL);

const FROM = { name: "DSP Rush", email: "rush@ucladsp.com" };
const from = () => process.env.EMAIL_FROM || `${FROM.name} <${FROM.email}>`;

// Where the app lives, for the link. Never taken from the request, which can be faked.
function appUrl() {
  const given = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return given && URL.canParse(given) ? given.replace(/\/+$/, "") : null;
}

// Why email cannot be sent from here, or null.
export function emailProblem(): string | null {
  const app = appUrl();
  if (!app) return "APP_URL is not set";
  if (emailIsLocal()) return isLocalUrl(process.env.MAILPIT_URL) ? null : "MAILPIT_URL is not set. Start the app with pnpm dev:local.";
  if (!process.env.RESEND_API_KEY) return "RESEND_API_KEY is not set";
  if (!app.startsWith("https://")) return "APP_URL has to be the live https address";
  return null;
}

// The same email for everyone in a release. No name, no result, no hint of one.
export function applicationUpdate() {
  const link = `${appUrl() ?? ""}/portal`;
  return {
    subject: "Application update",
    text: `There is an update in your Delta Sigma Pi rush portal. Sign in to see it:\n\n${link}\n`,
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1f1a2b"><p style="margin:0 0 24px;font-size:16px;line-height:1.5">There is an update in your Delta Sigma Pi rush portal. Sign in to see it.</p><p style="margin:0"><a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#4e2a84;color:#ffffff;font-size:16px;text-decoration:none">Open your portal</a></p><p style="margin:24px 0 0;font-size:14px;color:#6b6478">${link}</p></body></html>`,
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isUcla = (email: string) => /^[^@\s]+@(g\.)?ucla\.edu$/i.test(email);

export async function sendUpdate(to: string, key: string): Promise<Outcome> {
  const problem = emailProblem();
  if (problem) return { outcome: "rejected", error: problem, stop: true };
  return emailIsLocal() ? viaMailpit(to) : viaResend(to, key);
}

async function viaMailpit(to: string): Promise<Outcome> {
  const { subject, text, html } = applicationUpdate();
  try {
    const res = await fetch(`${process.env.MAILPIT_URL}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ From: { Name: FROM.name, Email: FROM.email }, To: [{ Email: to }], Subject: subject, Text: text, HTML: html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { outcome: "rejected", error: `Mailpit said ${res.status}` };
    return { outcome: "sent", providerId: ((await res.json()) as { ID?: string }).ID ?? null };
  } catch {
    return { outcome: "unsure", error: "No answer from Mailpit" };
  }
}

const TRIES = 4;

// Resend remembers a key for 24 hours and does not send the same one twice, so trying
// again after no answer is safe. https://resend.com/docs/dashboard/emails/idempotency-keys
async function viaResend(to: string, key: string): Promise<Outcome> {
  if (!isUcla(to)) return { outcome: "rejected", error: "Not a UCLA address" };
  let last: Outcome = { outcome: "unsure", error: "No answer from Resend" };
  // Once one try got no clear answer, a later no does not prove that nothing was sent.
  let maybe = false;
  const no = (error: string, stop?: boolean): Outcome => ({ outcome: maybe ? "unsure" : "rejected", error, ...(stop && { stop }) });
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    let pause = 1_000 * attempt;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ from: from(), to: [to], ...applicationUpdate() }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; name?: string };
      if (res.ok) return { outcome: "sent", providerId: body.id ?? null };
      const error = `Resend said ${res.status} ${body.name ?? ""}`.trim();
      // Same key, different email: the first one went through, or might have.
      if (res.status === 409 && body.name === "invalid_idempotent_request") return { outcome: "unsure", error };
      if ((res.status === 429 && body.name?.includes("quota")) || res.status === 401 || res.status === 403) return no(error, true);
      if (res.status === 429) {
        last = no(error); // too fast
        pause = Math.min(10_000, Number(res.headers.get("retry-after") ?? 1) * 1_000 || 1_000);
      } else if (res.status === 409 || res.status >= 500) {
        maybe = true;
        last = { outcome: "unsure", error };
      } else {
        return no(error);
      }
    } catch {
      maybe = true;
      last = { outcome: "unsure", error: "No answer from Resend" };
    }
    if (attempt < TRIES) await wait(pause);
  }
  return last;
}

// The "Application update" email: identical for everyone, sent once, and a failure never
// undoes a release. Locally it goes to Mailpit. The Resend side runs against a stand-in,
// so these tests cannot send real email.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMember, createTestCycle, inRollback, personas, runSql, serviceClient, type Persona } from "../helpers";

const svc = serviceClient();
let admin: Awaited<ReturnType<typeof createMember>>;

async function releasedCycle(rushees = 12) {
  const cycleId = await createTestCycle(admin, { stage: "cut1", rushees, actives: 6 });
  const { data: cut } = await svc.from("cuts").select("id, revision").eq("cycle_id", cycleId).single();
  const { data, error } = await admin.client.rpc("release_cut", { p_cut: 1, p_revision: cut!.revision });
  if (error) throw error;
  return { cycleId, cutId: data };
}
const log = async (cutId: string) => (await svc.from("email_log").select("*").eq("cut_id", cutId)).data!;
const statuses = async (cutId: string) => [...new Set((await log(cutId)).map((e) => e.status))].sort();

type Mail = { ID: string; To: { Address: string }[]; Subject: string };
async function inbox(address: string): Promise<{ subject: string; text: string; html: string; from: string }[]> {
  const base = process.env.TEST_MAILPIT_URL;
  const { messages } = (await (await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)).json()) as { messages: Mail[] };
  return Promise.all(messages.map(async (m) => {
    const full = (await (await fetch(`${base}/api/v1/message/${m.ID}`)).json()) as { Subject: string; Text: string; HTML: string; From: { Address: string } };
    return { subject: full.Subject, text: full.Text, html: full.HTML, from: full.From.Address };
  }));
}

const cycles: string[] = [];
beforeAll(async () => {
  admin = await createMember("admin", "approved");
});
afterAll(async () => {
  for (const id of cycles) await admin.client.rpc("delete_test_cycle", { p_cycle_id: id });
});

describe("to Mailpit, on local Supabase", () => {
  let cutId: string;
  let cycleId: string;
  let people: Persona[];

  beforeAll(async () => {
    ({ cutId, cycleId } = await releasedCycle(14));
    cycles.push(cycleId);
    people = await personas(cycleId, "rushee");
  }, 120_000);

  it("a mail problem leaves the release standing, and admins can see who", async () => {
    const { sendReleaseEmails } = await import("@/lib/email/release-emails");
    const real = process.env.MAILPIT_URL;
    process.env.MAILPIT_URL = "http://127.0.0.1:9"; // nothing answers here
    try {
      await sendReleaseEmails(cutId);
    } finally {
      process.env.MAILPIT_URL = real;
    }
    expect(await statuses(cutId)).toEqual(["failed"]);
    const { data: releases } = await svc.from("rushee_releases").select("released_status").in("rushee_id", people.map((p) => p.rusheeId!));
    expect(releases!.some((r) => r.released_status === "registered")).toBe(false);
    const { data: seen } = await admin.client.from("email_log").select("to_email, error").eq("cut_id", cutId);
    expect(seen).toHaveLength(14);
    expect(seen!.every((e) => e.error === "No answer from Mailpit")).toBe(true);
  });

  it("retrying, with two senders at once, gives each person exactly one email", async () => {
    const { sendReleaseEmails } = await import("@/lib/email/release-emails");
    expect((await admin.client.rpc("retry_release_emails", { p_cut_id: cutId })).data).toBe(14);
    const runs = await Promise.all([sendReleaseEmails(cutId), sendReleaseEmails(cutId), sendReleaseEmails(cutId)]);
    expect(runs.reduce((n, r) => n + r.sent, 0)).toBe(14);
    expect(await statuses(cutId)).toEqual(["sent"]);
    // Again: nothing to retry, nothing sent.
    expect((await admin.client.rpc("retry_release_emails", { p_cut_id: cutId })).data).toBe(0);
    expect(await sendReleaseEmails(cutId)).toEqual({ sent: 0, failed: 0, skipped: 0 });
    for (const p of people) expect(await inbox(p.email), p.email).toHaveLength(1);
  });

  it("everyone gets the identical email, with a link and no hint", async () => {
    const { data } = await svc.from("cut_decisions").select("rushee_id, advance").eq("cut_id", cutId);
    const went = new Map(data!.map((d) => [d.rushee_id, d.advance]));
    expect(new Set(went.values())).toEqual(new Set([true, false]));
    const mails = await Promise.all(people.map(async (p) => (await inbox(p.email))[0]));
    expect(new Set(mails.map((m) => JSON.stringify(m))).size, "one version for everybody").toBe(1);
    const [m] = mails;
    expect(m.subject).toBe("Application update");
    expect(m.text).toContain("http://localhost:3110/portal");
    expect(m.html).toContain('href="http://localhost:3110/portal"');
    expect(`${m.subject} ${m.text} ${m.html}`).not.toMatch(/congrat|sorry|unfortunate|regret|moving|forward|invit|accept|reject|declin|advance|\bcut\b|next round|aftermath|interview|bid|selected|decision|status/i);
  });

  it("the log says who was emailed, never what they were told", async () => {
    const [row] = await log(cutId);
    expect(Object.keys(row).sort()).toEqual(["attempts", "claimed_at", "created_at", "cut_id", "cycle_id", "error", "id", "provider_id", "rushee_id", "send_key", "sent_at", "status", "to_email", "unsure_since", "updated_at"]);
  });
});

describe("what may be sent again", () => {
  it("an email that may have arrived is retried only while its key still works", async () => {
    const { cycleId, cutId } = await releasedCycle(10);
    cycles.push(cycleId);
    const rows = (await log(cutId)).map((e) => e.id);
    const set = (i: number, sql: string) => runSql(`update public.email_log set ${sql} where id = $1`, [rows[i]]);
    await set(0, "status = 'failed', unsure_since = now() - interval '2 hours'"); // may have arrived, key still good
    await set(1, "status = 'failed', unsure_since = now() - interval '25 hours'"); // may have arrived, key gone
    await set(2, "status = 'failed', unsure_since = null, updated_at = now() - interval '9 days'"); // certainly not sent
    await set(3, "status = 'sending', claimed_at = now(), unsure_since = now()"); // being sent right now
    await set(4, "status = 'sending', claimed_at = now() - interval '10 minutes', unsure_since = now() - interval '10 minutes'"); // the server stopped
    await set(5, "status = 'sent'");
    await set(6, "status = 'skipped'");
    expect((await admin.client.rpc("retry_release_emails", { p_cut_id: cutId })).data).toBe(3);
    const now = new Map((await log(cutId)).map((e) => [e.id, e.status]));
    expect(rows.slice(0, 7).map((id) => now.get(id))).toEqual(["queued", "failed", "queued", "sending", "queued", "sent", "skipped"]);
  });

  it("keeps the key when unsure, and changes it after a clear no", async () => {
    const { cycleId, cutId } = await releasedCycle(10);
    cycles.push(cycleId);
    const claim = async (n: number) => (await svc.rpc("claim_release_emails", { p_cut_id: cutId, p_limit: n })).data!;
    const [a, b] = await claim(2);
    await svc.rpc("finish_release_email", { p_id: a.id, p_outcome: "unsure", p_error: "x" });
    await svc.rpc("finish_release_email", { p_id: b.id, p_outcome: "rejected", p_error: "x" });
    await admin.client.rpc("retry_release_emails", { p_cut_id: cutId });
    const keys = new Map((await claim(50)).map((e) => [e.id, e.send_key]));
    expect(keys.get(a.id)).toBe(a.send_key);
    expect(keys.get(b.id)).not.toBe(b.send_key);
  });

  it("a clear no on a retry does not forget that an earlier try may have arrived", async () => {
    const { cycleId, cutId } = await releasedCycle(10);
    cycles.push(cycleId);
    const [a] = (await svc.rpc("claim_release_emails", { p_cut_id: cutId, p_limit: 1 })).data!;
    await svc.rpc("finish_release_email", { p_id: a.id, p_outcome: "unsure", p_error: "No answer" });
    const first = (await log(cutId)).find((e) => e.id === a.id)!;
    // The retry hits the daily limit.
    await admin.client.rpc("retry_release_emails", { p_cut_id: cutId });
    await svc.rpc("claim_release_emails", { p_cut_id: cutId, p_limit: 50 });
    await svc.rpc("finish_release_email", { p_id: a.id, p_outcome: "rejected", p_error: "Daily limit" });
    const second = (await log(cutId)).find((e) => e.id === a.id)!;
    expect([second.status, second.send_key, second.unsure_since]).toEqual(["failed", first.send_key, first.unsure_since]);
  });

  it("takes exactly as many as asked for, whatever plan the database picks", async () => {
    const { cycleId, cutId } = await releasedCycle(12);
    cycles.push(cycleId);
    for (const off of [[], ["hashjoin", "hashagg"], ["hashjoin", "mergejoin", "hashagg", "sort", "material"], ["nestloop"]]) {
      await inRollback(async (db) => {
        for (const o of off) await db.query(`set local enable_${o} = off`);
        const { rows } = await db.query("select * from public.claim_release_emails($1, 5)", [cutId]);
        expect(rows.length, `without ${off.join(", ") || "nothing"}`).toBe(5);
        const left = await db.query("select 1 from public.email_log where cut_id = $1 and status = 'queued'", [cutId]);
        expect(left.rowCount).toBe(7);
      });
    }
  });
});

describe("through Resend, anywhere but local", () => {
  const ENV = { NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL, APP_URL: process.env.APP_URL, RESEND_API_KEY: process.env.RESEND_API_KEY };
  type Call = { key: string | null; body: { to: string[]; from: string; subject: string } };
  let calls: Call[];
  let answer: (n: number) => Response;
  const realFetch = globalThis.fetch;
  const json = (status: number, body: object, headers = {}) => new Response(JSON.stringify(body), { status, headers });

  beforeEach(() => {
    calls = [];
    answer = () => json(200, { id: "re_1" });
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 500 });
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://hosted.example.com", APP_URL: "https://rush.example.com/", RESEND_API_KEY: "re_test" });
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const to = String(url instanceof Request ? url.url : url);
      if (to.startsWith("http://127.0.0.1")) return realFetch(url, init);
      if (to !== "https://api.resend.com/emails") throw new Error(`Unexpected request to ${to}`);
      calls.push({ key: new Headers(init!.headers).get("idempotency-key"), body: JSON.parse(String(init!.body)) });
      return answer(calls.length);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock("@/lib/supabase/admin");
    Object.assign(process.env, ENV);
    vi.resetModules();
  });
  const transport = () => import("@/lib/email/transport");

  it("sends to one person with the key, from the verified domain", async () => {
    const { sendUpdate } = await transport();
    expect(await sendUpdate("a@g.ucla.edu", "key-1")).toEqual({ outcome: "sent", providerId: "re_1" });
    expect(calls).toEqual([{ key: "key-1", body: expect.objectContaining({ to: ["a@g.ucla.edu"], from: "DSP Rush <rush@ucladsp.com>", subject: "Application update" }) }]);
    expect(JSON.stringify(calls[0].body)).toContain("https://rush.example.com/portal");
  });

  it("never sends to a test persona or any address outside UCLA", async () => {
    const { sendUpdate } = await transport();
    for (const to of ["rushee-strong.abc123@dsp.test", "a@gmail.com", "a@ucla.edu.evil.com", "a@g.ucla.edu, b@gmail.com"]) {
      expect((await sendUpdate(to, "k")).outcome).toBe("rejected");
    }
    expect(calls).toEqual([]);
  });

  it("repeats with the same key after no answer, a server error or going too fast", async () => {
    const { sendUpdate } = await transport();
    answer = (n) => {
      if (n === 1) throw new Error("timed out");
      if (n === 2) return json(500, { name: "application_error" });
      if (n === 3) return json(429, { name: "rate_limit_exceeded" }, { "retry-after": "1" });
      return json(200, { id: "re_9" });
    };
    expect((await sendUpdate("a@ucla.edu", "same")).outcome).toBe("sent");
    expect(calls.map((c) => c.key)).toEqual(["same", "same", "same", "same"]);
  });

  it("says unsure when it may have been sent, and rejected only when it certainly was not", async () => {
    const { sendUpdate } = await transport();
    answer = () => { throw new Error("timed out"); };
    expect((await sendUpdate("a@ucla.edu", "k")).outcome).toBe("unsure");
    answer = () => json(409, { name: "invalid_idempotent_request" });
    expect((await sendUpdate("a@ucla.edu", "k")).outcome).toBe("unsure");
    // No answer first, then too fast: the first try may still have gone out.
    calls = [];
    answer = (n) => { if (n === 1) throw new Error("timed out"); return json(429, { name: "rate_limit_exceeded" }); };
    expect((await sendUpdate("a@ucla.edu", "k")).outcome).toBe("unsure");
    // No answer first, then a clear no of any kind: the same.
    for (const [status, name] of [[422, "missing_required_field"], [429, "daily_quota_exceeded"], [403, "validation_error"]] as const) {
      calls = [];
      answer = (n) => { if (n === 1) throw new Error("timed out"); return json(status, { name }); };
      expect((await sendUpdate("a@ucla.edu", "k")).outcome, name).toBe("unsure");
    }
    answer = () => json(422, { name: "missing_required_field" });
    expect((await sendUpdate("a@ucla.edu", "k")).outcome).toBe("rejected");
  });

  it("stops at once when every email would fail: daily limit, bad key, missing settings", async () => {
    const { sendUpdate, emailProblem } = await transport();
    for (const [status, name] of [[429, "daily_quota_exceeded"], [401, "validation_error"], [403, "validation_error"]] as const) {
      answer = () => json(status, { name });
      calls = [];
      expect(await sendUpdate("a@ucla.edu", "k")).toMatchObject({ outcome: "rejected", stop: true });
      expect(calls).toHaveLength(1);
    }
    process.env.RESEND_API_KEY = "";
    expect(emailProblem()).toMatch(/RESEND_API_KEY/);
    process.env.RESEND_API_KEY = "re_test";
    process.env.APP_URL = "http://localhost:3000";
    expect(emailProblem()).toMatch(/APP_URL/);
  });

  it("a test cycle released away from local is marked skipped, and nothing is sent", async () => {
    vi.useRealTimers();
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: ENV.NEXT_PUBLIC_SUPABASE_URL });
    const { cycleId, cutId } = await releasedCycle(10);
    cycles.push(cycleId);
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://hosted.example.com";
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({ createAdminClient: () => svc }));
    const { sendReleaseEmails } = await import("@/lib/email/release-emails");
    expect(await sendReleaseEmails(cutId)).toEqual({ sent: 0, failed: 0, skipped: 10 });
    expect(await statuses(cutId)).toEqual(["skipped"]);
    expect(calls).toEqual([]);
  });

  it("when the daily limit hits partway, the rest wait and can be sent later without repeats", async () => {
    vi.useRealTimers();
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: ENV.NEXT_PUBLIC_SUPABASE_URL });
    const { cycleId, cutId } = await releasedCycle(12);
    cycles.push(cycleId);
    // Pretend these are real people in a real cycle. The stand-in gets the requests.
    await runSql("update public.email_log set to_email = id || '@g.ucla.edu' where cut_id = $1", [cutId]);
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://hosted.example.com";
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminClient: () => ({
        rpc: async (fn: string, args: never) => {
          const r = await svc.rpc(fn as "claim_release_emails", args);
          return fn === "claim_release_emails" ? { ...r, data: r.data?.map((m) => ({ ...m, is_test: false })) } : r;
        },
      }),
    }));
    const { sendReleaseEmails } = await import("@/lib/email/release-emails");
    answer = (n) => (n <= 7 ? json(200, { id: `re_${n}` }) : json(429, { name: "daily_quota_exceeded" }));
    expect(await sendReleaseEmails(cutId)).toEqual({ sent: 7, failed: 3, skipped: 0 });
    expect(calls).toHaveLength(8);
    const count = async (s: string) => (await log(cutId)).filter((e) => e.status === s).length;
    expect([await count("sent"), await count("failed"), await count("queued")]).toEqual([7, 3, 2]);

    answer = (n) => json(200, { id: `re_${n}` });
    await admin.client.rpc("retry_release_emails", { p_cut_id: cutId });
    expect((await sendReleaseEmails(cutId)).sent).toBe(5);
    expect(await statuses(cutId)).toEqual(["sent"]);
    const accepted = calls.filter((_, i) => i !== 7).map((c) => c.body.to[0]);
    expect(new Set(accepted).size).toBe(12);
    expect(accepted).toHaveLength(12);
  });
});

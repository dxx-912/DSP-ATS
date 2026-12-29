// Day by day test rush commands: the seat locks for the day, Run today needs a seat, Next
// day moves on, and only real admins send any of it.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMember, serviceClient } from "../helpers";

type Member = Awaited<ReturnType<typeof createMember>>;

describe("day by day test rush commands", () => {
  let admin: Member;
  let active: Member;
  let runId: string;
  // A test rush someone is playing right now is left alone, and these tests are skipped.
  let busy = false;
  const svc = serviceClient();
  const row = async () => (await svc.from("test_runs").select("*").eq("id", runId).single()).data!;
  const send = (cmd: string, seat?: string) => admin.client.rpc("test_run_command", { p_run_id: runId, p_command: cmd, p_seat: seat as string });

  beforeAll(async () => {
    [admin, active] = await Promise.all([createMember("admin", "approved"), createMember("active", "approved")]);
    // One live run at a time. Tests never leave one behind, but a dead runner might have.
    const { data: live } = await svc.from("test_runs").select("id, heartbeat_at, created_at").in("status", ["requested", "starting", "running", "checking"]);
    busy = (live ?? []).some((r) => Date.now() - new Date(r.heartbeat_at ?? r.created_at).getTime() < 60_000);
    if (busy) return;
    await svc.from("test_runs").update({ status: "stopped" }).in("status", ["requested", "starting", "running", "checking"]);
    const { data, error } = await admin.client.rpc("request_test_run", {
      p_seat: "admin", p_path: "bid", p_pace: "fast", p_seed: 7, p_rushees: 30, p_actives: 15, p_empty_seat: false, p_mode: "days",
    });
    expect(error).toBeNull();
    runId = data!;
    await svc.from("test_runs").update({ status: "running", days_total: 6 }).eq("id", runId);
  });

  beforeEach((ctx) => {
    if (busy) ctx.skip();
  });

  afterAll(async () => {
    if (runId) await svc.from("test_runs").update({ status: "stopped" }).eq("id", runId);
  });

  it("starts with no seat, and Run today is refused until one is picked", async () => {
    expect(await row()).toMatchObject({ mode: "days", day_state: "pick", day_seat: null });
    expect((await send("run_today")).error?.message).toMatch(/pick your seat/i);
  });

  it("picking a seat locks it for the day; the same seat again is fine, another is refused", async () => {
    expect((await send("seat", "rushee")).error).toBeNull();
    expect(await row()).toMatchObject({ seat: "rushee", day_seat: "rushee", day_state: "ready" });
    expect((await send("seat", "rushee")).error).toBeNull();
    expect((await send("seat", "admin")).error?.message).toMatch(/locked for today/i);
    expect((await send("seat", "active")).error?.message).toMatch(/locked for today/i);
    expect((await row()).seat).toBe("rushee");
  });

  it("Run today counts each press, and is refused while today is running", async () => {
    const before = (await row()).run_today_count;
    expect((await send("run_today")).error).toBeNull();
    expect((await row()).run_today_count).toBe(before + 1);
    await svc.from("test_runs").update({ day_state: "running" }).eq("id", runId);
    expect((await send("run_today")).error?.message).toMatch(/already running/i);
    await svc.from("test_runs").update({ day_state: "done" }).eq("id", runId);
    expect((await send("run_today")).error).toBeNull();
  });

  it("Next day marks the run as moving; seats and a second Next day wait for the new day", async () => {
    expect((await send("next_day")).error).toBeNull();
    expect(await row()).toMatchObject({ day_state: "moving", next_day_count: 1 });
    expect((await send("next_day")).error?.message).toMatch(/already moving/i);
    expect((await send("seat", "rushee")).error?.message).toMatch(/next day to start/i);
    // The runner unlocks the seat for the new day.
    await svc.from("test_runs").update({ day_seat: null, day_state: "pick", day_index: 1 }).eq("id", runId);
    expect((await send("seat", "admin")).error).toBeNull();
    expect(await row()).toMatchObject({ seat: "admin", day_seat: "admin" });
  });

  it("Next day is refused on the last day", async () => {
    await svc.from("test_runs").update({ day_index: 5, day_state: "done" }).eq("id", runId);
    expect((await send("next_day")).error?.message).toMatch(/last day/i);
  });

  it("only real admins send commands", async () => {
    const r = await active.client.rpc("test_run_command", { p_run_id: runId, p_command: "next_day" });
    expect(r.error).not.toBeNull();
    const start = await active.client.rpc("request_test_run", {
      p_seat: "admin", p_path: "bid", p_pace: "fast", p_seed: 7, p_rushees: 30, p_actives: 15, p_empty_seat: false, p_mode: "days",
    });
    expect(start.error).not.toBeNull();
  });

  it("a whole rush run has no days", async () => {
    await svc.from("test_runs").update({ status: "stopped" }).eq("id", runId);
    const { data } = await admin.client.rpc("request_test_run", {
      p_seat: "active", p_path: "votes", p_pace: "fast", p_seed: 7, p_rushees: 30, p_actives: 15, p_empty_seat: false,
    });
    const whole = data!;
    await svc.from("test_runs").update({ status: "running" }).eq("id", whole);
    const r = await admin.client.rpc("test_run_command", { p_run_id: whole, p_command: "run_today" });
    expect(r.error?.message).toMatch(/only day by day/i);
    // Its seat still switches freely.
    expect((await admin.client.rpc("test_run_command", { p_run_id: whole, p_command: "seat", p_seat: "rushee" })).error).toBeNull();
    await svc.from("test_runs").update({ status: "stopped" }).eq("id", whole);
  });
});

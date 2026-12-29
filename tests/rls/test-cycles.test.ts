// Test cycles: personas are sandboxed in their own cycle, real users never see
// them, only real admins can create, enter or delete them, and the engine keeps
// the rules (vote budgets, Cut 1, determinism) it simulates.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DOOR_ACTIVE, LIMITS } from "@/lib/test-cycles/config";
import { populate, setStage, simulateLive } from "@/lib/test-cycles/engine";
import { toLocalInput } from "@/lib/time";
import { ROSTER } from "@/lib/test-cycles/roster";
import {
  REGISTRATION,
  TINY_JPEG,
  actAs,
  anonClient,
  createMember,
  createRushee,
  inRollback,
  openActiveCycle,
  serviceClient,
  visibleRows,
  type Client,
  createTestCycle,
} from "../helpers";

const PASSWORD = "test-password-1234";
type Persona = { id: string; email: string; client: Client };

// A bare test cycle made with the service role, like create_test_cycle would.
async function makeTestCycle(): Promise<{ id: string; events: { id: string; round_number: number }[] }> {
  const svc = serviceClient();
  const { data: cycle, error } = await svc
    .from("cycles")
    .insert({ name: `Sandbox ${randomUUID().slice(0, 6)}`, status: "active", is_test: true, registration_open: true, test_config: {} })
    .select("id")
    .single();
  if (error) throw error;
  const { data: events, error: eventsError } = await svc
    .from("events")
    .insert([1, 2, 3].map((n) => ({ cycle_id: cycle.id, round_number: n, name: `Round ${n}`, voting_enabled: true })))
    .select("id, round_number");
  if (eventsError) throw eventsError;
  await svc.from("status_templates").insert({ cycle_id: cycle.id, status: "registered", title: "Registered", body: "Hi" });
  return { id: cycle.id, events: events! };
}

async function makePersona(cycleId: string, kind: "rushee" | "active" | "new_user"): Promise<Persona> {
  const svc = serviceClient();
  const email = `${kind.replace("_", "")}.${randomUUID().slice(0, 8)}@dsp.test`;
  const { data: reservation, error: rErr } = await svc.from("test_personas").insert({ cycle_id: cycleId, email, kind }).select("id").single();
  if (rErr) throw rErr;
  const { data, error } = await svc.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  const { error: linkErr } = await svc.from("test_personas").update({ user_id: id }).eq("id", reservation.id);
  if (linkErr) throw linkErr;
  await svc.from("profiles").update({ full_name: `Persona ${kind}`, is_test: true }).eq("user_id", id);

  if (kind === "active") {
    const { error: mErr } = await svc.from("members").insert({ user_id: id, role: "active", status: "approved", approved_at: new Date().toISOString() });
    if (mErr) throw mErr;
  }
  if (kind === "rushee") {
    const { data: r, error: rushErr } = await svc.from("rushees").insert({ cycle_id: cycleId, user_id: id, year: "First year", major: "Economics" }).select("id").single();
    if (rushErr) throw rushErr;
    await svc.from("rushee_pipeline").insert({ rushee_id: r.id });
    await svc.from("rushee_releases").insert({ rushee_id: r.id, title: "Registered", message: "Hi" });
  }

  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id, email, client };
}

describe("persona accounts", () => {
  let cycleId: string;
  beforeAll(async () => {
    cycleId = (await makeTestCycle()).id;
  });

  it("a @dsp.test account cannot be created unless a persona reserved it", async () => {
    const { error } = await serviceClient().auth.admin.createUser({ email: `nobody.${randomUUID().slice(0, 8)}@dsp.test`, email_confirm: true });
    expect(error).not.toBeNull();
  });

  it("the login form check and OTP sign up still refuse persona emails", async () => {
    const p = await makePersona(cycleId, "rushee");
    expect((await anonClient().rpc("is_allowed_email", { p_email: p.email })).data).toBe(false);
    const { error } = await anonClient().auth.signInWithOtp({ email: `x.${randomUUID().slice(0, 8)}@dsp.test`, options: { shouldCreateUser: true } });
    expect(error).not.toBeNull();
  });

  it("a real account cannot be linked to a persona row", async () => {
    const real = await createMember("active", "approved");
    const { error } = await serviceClient()
      .from("test_personas")
      .insert({ cycle_id: cycleId, email: `steal.${randomUUID().slice(0, 8)}@dsp.test`, kind: "active", user_id: real.id });
    expect(error).not.toBeNull();
  });

  it("a persona can never be made an admin", async () => {
    const p = await makePersona(cycleId, "active");
    const { error } = await serviceClient().from("members").update({ role: "admin" }).eq("user_id", p.id);
    expect(error?.message).toMatch(/cannot be admins/);
  });

  it("users cannot write persona rows, and only see their own", async () => {
    const p = await makePersona(cycleId, "active");
    const real = await createMember("active", "approved");
    expect(await visibleRows(real.client, "test_personas")).toEqual([]);
    const own = await visibleRows(p.client, "test_personas");
    expect(own.map((r) => r.user_id)).toEqual([p.id]);
    const { error } = await p.client.from("test_personas").insert({ cycle_id: cycleId, email: `x.${randomUUID().slice(0, 8)}@dsp.test`, kind: "rushee" });
    expect(error).not.toBeNull();
  });
});

describe("sandbox", () => {
  let real: { cycleId: string; rushee: Awaited<ReturnType<typeof createRushee>>; active: Awaited<ReturnType<typeof createMember>> };
  let test: { id: string; events: { id: string; round_number: number }[] };
  let personaRushee: Persona;
  let personaActive: Persona;
  let testRusheeId: string;

  beforeAll(async () => {
    real = { cycleId: (await openActiveCycle()).id, rushee: await createRushee(), active: await createMember("active", "approved") };
    test = await makeTestCycle();
    personaRushee = await makePersona(test.id, "rushee");
    personaActive = await makePersona(test.id, "active");
    testRusheeId = (await serviceClient().from("rushees").select("id").eq("user_id", personaRushee.id).single()).data!.id;
  });

  it("a test cycle does not count against the one real active cycle", async () => {
    const { count } = await serviceClient().from("cycles").select("id", { count: "exact", head: true }).eq("status", "active").eq("is_test", false);
    expect(count).toBe(1);
    const { error } = await serviceClient().from("cycles").insert({ name: `Second ${randomUUID().slice(0, 6)}`, status: "active" });
    expect(error).not.toBeNull();
  });

  it("a persona rushee lives in the test cycle and sees nothing real", async () => {
    expect((await personaRushee.client.rpc("my_cycle_id")).data).toBe(test.id);
    expect((await visibleRows(personaRushee.client, "cycles")).map((c) => c.id)).toEqual([test.id]);
    expect((await visibleRows(personaRushee.client, "rushees")).map((r) => r.user_id)).toEqual([personaRushee.id]);
    expect((await personaRushee.client.from("profiles").select("user_id").eq("user_id", real.rushee.id)).data).toEqual([]);
    expect(await visibleRows(personaRushee.client, "rushee_pipeline")).toEqual([]);
  });

  it("a persona active sees test rushees only, and no real member or rushee profile", async () => {
    const rushees = await visibleRows(personaActive.client, "rushees");
    expect(rushees.length).toBeGreaterThan(0);
    expect(rushees.every((r) => r.cycle_id === test.id)).toBe(true);
    const pipeline = await visibleRows(personaActive.client, "rushee_pipeline");
    expect(pipeline.map((p) => p.rushee_id)).toEqual([testRusheeId]);
    for (const uid of [real.rushee.id, real.active.id]) {
      expect((await personaActive.client.from("profiles").select("user_id").eq("user_id", uid)).data).toEqual([]);
    }
  });

  it("a real active sees no test cycle, persona, or persona profile", async () => {
    expect((await real.active.client.rpc("my_cycle_id")).data).toBe(real.cycleId);
    expect((await visibleRows(real.active.client, "cycles")).map((c) => c.id)).toEqual([real.cycleId]);
    expect((await visibleRows(real.active.client, "rushees")).some((r) => r.cycle_id === test.id)).toBe(false);
    expect((await real.active.client.from("rushee_pipeline").select("rushee_id").eq("rushee_id", testRusheeId)).data).toEqual([]);
    for (const uid of [personaRushee.id, personaActive.id]) {
      expect((await real.active.client.from("profiles").select("user_id").eq("user_id", uid)).data).toEqual([]);
    }
  });

  it("a real rushee still registers into and sees only the real cycle", async () => {
    expect((await real.rushee.client.rpc("registration_status")).data?.[0]?.cycle_id).toBe(real.cycleId);
    expect((await visibleRows(real.rushee.client, "events")).every((e) => e.cycle_id === real.cycleId)).toBe(true);
  });

  it("a new user persona registers into the test cycle", async () => {
    const p = await makePersona(test.id, "new_user");
    expect((await p.client.rpc("registration_status")).data?.[0]?.cycle_id).toBe(test.id);
    const { data, error } = await p.client.rpc("register_rushee", REGISTRATION);
    expect(error).toBeNull();
    expect(data!.cycle_id).toBe(test.id);
  });

  it("photos stay in their world", async () => {
    const svc = serviceClient();
    const testPath = `${test.id}/${testRusheeId}/registration-sandbox.jpg`;
    const realPath = `${real.cycleId}/${real.rushee.rushee.id}/registration-sandbox.jpg`;
    await svc.storage.from("photos").upload(testPath, TINY_JPEG, { contentType: "image/jpeg", upsert: true });
    await svc.storage.from("photos").upload(realPath, TINY_JPEG, { contentType: "image/jpeg", upsert: true });
    expect((await real.active.client.rpc("readable_photos", { p_paths: [testPath] })).data).toEqual([]);
    expect((await personaActive.client.rpc("readable_photos", { p_paths: [realPath] })).data).toEqual([]);
    expect((await personaActive.client.rpc("readable_photos", { p_paths: [testPath] })).data).toEqual([testPath]);
  });

  it("participation counts members of the event's own world", async () => {
    const admin = await createMember("admin", "approved");
    const r1 = test.events.find((e) => e.round_number === 1)!;
    const { data } = await admin.client.rpc("event_participation", { p_event_id: r1.id });
    const { count } = await serviceClient().from("test_personas").select("id, profiles!inner(members!inner(status))", { count: "exact", head: true })
      .eq("cycle_id", test.id).eq("profiles.members.status", "approved");
    expect(data?.[0]?.members).toBe(count);
  });

  it("real cycle functions refuse test cycles", async () => {
    const admin = await createMember("admin", "approved");
    expect((await admin.client.rpc("close_cycle", { p_cycle_id: test.id })).error).not.toBeNull();
    const { data: draft } = await serviceClient().from("cycles").insert({ name: `Draft test ${randomUUID().slice(0, 6)}`, is_test: true, test_config: {} }).select("id").single();
    expect((await admin.client.rpc("activate_cycle", { p_cycle_id: draft!.id })).error).not.toBeNull();
  });
});

describe("test cycle functions", () => {
  let admin: Awaited<ReturnType<typeof createMember>>;
  let otherAdmin: Awaited<ReturnType<typeof createMember>>;
  let active: Awaited<ReturnType<typeof createMember>>;
  let test: { id: string };
  let persona: Persona;

  beforeAll(async () => {
    await openActiveCycle();
    admin = await createMember("admin", "approved");
    otherAdmin = await createMember("admin", "approved");
    active = await createMember("active", "approved");
    test = await makeTestCycle();
    persona = await makePersona(test.id, "active");
  });

  it("actives and personas cannot run any test cycle function", async () => {
    for (const c of [active.client, persona.client]) {
      expect((await c.rpc("create_test_cycle", { p_name: `Nope ${randomUUID().slice(0, 6)}`, p_config: {} })).error).not.toBeNull();
      expect((await c.rpc("set_test_focus", { p_cycle_id: test.id })).error).not.toBeNull();
      expect((await c.rpc("log_test_act_as", { p_persona_user_id: persona.id })).error).not.toBeNull();
      expect((await c.rpc("log_test_cycle_event", { p_cycle_id: test.id, p_action: "simulate", p_details: {} })).error).not.toBeNull();
      expect((await c.rpc("delete_test_cycle", { p_cycle_id: test.id })).error).not.toBeNull();
    }
    expect((await serviceClient().from("cycles").select("id").eq("id", test.id)).data).toHaveLength(1);
  });

  it("create_test_cycle makes an active test cycle with events, next to the real one, and is audited", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      const { rows } = await db.query("select * from public.create_test_cycle('Rollback test', '{\"seed\": 1}')");
      expect(rows[0]).toMatchObject({ status: "active", is_test: true });
      expect((await db.query("select count(*)::int as n from public.events where cycle_id = $1", [rows[0].id])).rows[0].n).toBe(5);
      const { rows: log } = await db.query("select actor_user_id from public.audit_log where action = 'test_cycle.create' and target_id = $1", [rows[0].id]);
      expect(log).toEqual([{ actor_user_id: admin.id }]);
    });
  });

  it("act-as only works on personas and is audited", async () => {
    expect((await admin.client.rpc("log_test_act_as", { p_persona_user_id: active.id })).error).not.toBeNull();
    const { data, error } = await admin.client.rpc("log_test_act_as", { p_persona_user_id: persona.id });
    expect(error).toBeNull();
    expect(data).toBe(persona.email);
    const { data: log } = await serviceClient().from("audit_log").select("actor_user_id").eq("action", "test_cycle.act_as").eq("target_id", persona.id);
    expect(log).toContainEqual({ actor_user_id: admin.id });
  });

  it("admin view moves only that admin into the test cycle, and back", async () => {
    const realCycle = (await admin.client.rpc("my_cycle_id")).data;
    expect((await admin.client.rpc("set_test_focus", { p_cycle_id: test.id })).error).toBeNull();
    expect((await admin.client.rpc("my_cycle_id")).data).toBe(test.id);
    expect((await admin.client.rpc("my_test_context")).data?.[0]).toMatchObject({ mode: "admin_focus", cycle_id: test.id });
    expect((await otherAdmin.client.rpc("my_cycle_id")).data).toBe(realCycle);
    expect((await admin.client.rpc("set_test_focus", { p_cycle_id: null as unknown as string })).error).toBeNull();
    expect((await admin.client.rpc("my_cycle_id")).data).toBe(realCycle);
  });

  it("admin view ends by itself after 12 hours, unless a test rush is playing on the cycle", async () => {
    await inRollback(async (db) => {
      const real = (await db.query("select id from public.cycles where status = 'active' and not is_test")).rows[0]?.id ?? null;
      const state = async () => {
        await actAs(db, admin.id);
        const { rows } = await db.query("select public.my_cycle_id() as cycle, (select count(*)::int from public.my_test_context()) as shown, (select count(*)::int from public.my_test_run()) as run");
        await db.query("reset role");
        return rows[0];
      };
      const age = (hours: number) => db.query("update private.admin_test_focus set created_at = now() - make_interval(hours => $2) where user_id = $1", [admin.id, hours]);

      await actAs(db, admin.id);
      await db.query("select public.set_test_focus($1)", [test.id]);
      await db.query("reset role");
      await age(11);
      expect(await state()).toEqual({ cycle: test.id, shown: 1, run: 0 });
      await age(13);
      expect(await state()).toEqual({ cycle: real, shown: 0, run: 0 });

      await db.query("update public.test_runs set status = 'stopped' where status in ('requested', 'starting', 'running', 'checking')");
      await db.query("insert into public.test_runs (seat, path, pace, seed, rushees, actives, requested_by, cycle_id, status) values ('admin', 'votes', 'fast', 1, 30, 15, $1, $2, 'running')", [admin.id, test.id]);
      expect(await state()).toEqual({ cycle: test.id, shown: 1, run: 1 });

      // Turning it on again starts a new 12 hours.
      await db.query("update public.test_runs set status = 'passed' where cycle_id = $1", [test.id]);
      expect(await state()).toMatchObject({ cycle: real });
      await actAs(db, admin.id);
      await db.query("select public.set_test_focus($1)", [test.id]);
      expect(await state()).toMatchObject({ cycle: test.id });
    });
  });

  it("admin view refuses a real cycle", async () => {
    const realCycle = (await admin.client.rpc("my_cycle_id")).data!;
    expect((await admin.client.rpc("set_test_focus", { p_cycle_id: realCycle })).error).not.toBeNull();
  });

  it("delete_test_cycle removes the cycle and its persona accounts, refuses real cycles, and is audited", async () => {
    const doomed = await makeTestCycle();
    const p = await makePersona(doomed.id, "rushee");
    const realCycle = (await admin.client.rpc("my_cycle_id")).data!;
    expect((await admin.client.rpc("delete_test_cycle", { p_cycle_id: realCycle })).error).not.toBeNull();
    expect((await admin.client.rpc("delete_test_cycle", { p_cycle_id: doomed.id })).error).toBeNull();
    const svc = serviceClient();
    expect((await svc.from("cycles").select("id").eq("id", doomed.id)).data).toEqual([]);
    expect((await svc.auth.admin.getUserById(p.id)).data.user).toBeNull();
    const { data: log } = await svc.from("audit_log").select("actor_user_id").eq("action", "test_cycle.delete").eq("target_id", doomed.id);
    expect(log).toEqual([{ actor_user_id: admin.id }]);
  });
});

describe("engine", () => {
  const svc = serviceClient();
  const made: string[] = [];
  let admin: Awaited<ReturnType<typeof createMember>>;

  async function newCycle() {
    const { data, error } = await svc
      .from("cycles")
      .insert({ name: `Engine ${randomUUID().slice(0, 6)}`, status: "active", is_test: true, registration_open: true, test_config: {} })
      .select("id")
      .single();
    if (error) throw error;
    const rows = [
      { n: 1, name: "Meet the Chapter", v: true },
      { n: 2, name: "Social Night", v: true },
      { n: 3, name: "Professional Night", v: true },
      { n: 4, name: "Aftermath", v: false },
      { n: 5, name: "Bid Interviews", v: false },
    ];
    await svc.from("events").insert(rows.map((r) => ({ cycle_id: data.id, round_number: r.n, name: r.name, voting_enabled: r.v })));
    await svc.from("status_templates").insert(
      (["registered", "invited_next_round", "not_moving_forward", "application_open"] as const).map((status) => ({ cycle_id: data.id, status, title: status, body: status })),
    );
    made.push(data.id);
    return data.id;
  }

  const personaByKey = async (cycleId: string, key: string) =>
    (await svc.from("test_personas").select("user_id").eq("cycle_id", cycleId).eq("persona_key", key).single()).data!.user_id!;
  const rusheeOf = async (userId: string) => (await svc.from("rushees").select("id").eq("user_id", userId).single()).data!.id;
  const memberOf = async (userId: string) => (await svc.from("members").select("id").eq("user_id", userId).single()).data!.id;

  beforeAll(async () => {
    admin = await createMember("admin", "approved");
  });

  afterAll(async () => {
    for (const id of made) await admin.client.rpc("delete_test_cycle", { p_cycle_id: id });
  });

  it("builds a cycle at Round 3 that keeps every rule it simulates", async () => {
    const id = await newCycle();
    const result = await populate(svc, id, { name: "x", rushees: 30, actives: 8, stage: "round3", seed: 7 }, { photos: false });
    expect(result).toMatchObject({ personas: 40, rushees: 30, actives: 8 });

    const { data: events } = await svc.from("events").select("id, round_number, voting_state, checkin_open, vote_budget").eq("cycle_id", id).order("round_number");
    expect(events!.map((e) => e.voting_state)).toEqual(["closed", "closed", "open", "not_started", "not_started"]);
    expect(events!.map((e) => e.checkin_open)).toEqual([false, false, true, false, false]);
    expect((await svc.from("cycles").select("registration_open").eq("id", id).single()).data!.registration_open).toBe(false);

    // Rush dates, one event a day, with the cycle's clock set to Round 3.
    const { data: dates } = await svc.from("events").select("starts_at").eq("cycle_id", id).order("round_number");
    expect(dates!.map((d) => toLocalInput(d.starts_at).slice(0, 10))).toEqual(["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15"]);
    const { data: clock } = await svc.from("cycles").select("test_config").eq("id", id).single();
    expect(toLocalInput((clock!.test_config as { now: string }).now)).toBe("2027-01-13T19:00");
    await inRollback(async (db) => {
      const { rows } = await db.query("select private.rushee_edit_open($1) as open", [id]);
      expect(rows[0].open).toBe(false);
    });

    // Self check-ins carry a selfie, manual ones do not, and one active works the door.
    const { data: checkIns } = await svc.from("check_ins").select("method, photo_path").in("event_id", events!.map((e) => e.id));
    expect(checkIns!.length).toBeGreaterThan(0);
    for (const c of checkIns!) expect(Boolean(c.photo_path)).toBe(c.method === "self");
    const door = await memberOf(await personaByKey(id, DOOR_ACTIVE));
    expect((await svc.from("door_actives").select("member_id").eq("cycle_id", id)).data).toEqual([{ member_id: door }]);

    // Vote budget per voter per event.
    for (const e of events!.filter((x) => x.round_number <= 3)) {
      const { data: votes } = await svc.from("votes").select("voter_member_id, count").eq("event_id", e.id);
      const per = new Map<string, number>();
      for (const v of votes!) per.set(v.voter_member_id, (per.get(v.voter_member_id) ?? 0) + v.count);
      for (const total of per.values()) expect(total).toBeLessThanOrEqual(e.vote_budget);
    }

    // Fixed scenarios.
    const strong = await rusheeOf(await personaByKey(id, "rushee-strong"));
    const cut = await rusheeOf(await personaByKey(id, "rushee-cut"));
    const typical = await rusheeOf(await personaByKey(id, "rushee-typical"));
    expect((await svc.from("rushee_pipeline").select("current_round, internal_status").eq("rushee_id", strong).single()).data).toEqual({ current_round: 3, internal_status: "active" });
    expect((await svc.from("rushee_pipeline").select("internal_status, cut_after_round").eq("rushee_id", cut).single()).data).toEqual({ internal_status: "cut", cut_after_round: 2 });
    expect((await svc.from("rushee_releases").select("released_status").eq("rushee_id", cut).single()).data!.released_status).toBe("not_moving_forward");

    const r3 = events!.find((e) => e.round_number === 3)!;
    expect((await svc.from("check_ins").select("id").eq("event_id", r3.id).eq("rushee_id", typical)).data).toEqual([]);
    expect((await svc.from("check_ins").select("id").eq("event_id", r3.id).eq("rushee_id", cut)).data).toEqual([]);

    const notVoted = await memberOf(await personaByKey(id, "active-typical"));
    const voted = await memberOf(await personaByKey(id, "active-voted"));
    expect((await svc.from("votes").select("id").eq("event_id", r3.id).eq("voter_member_id", notVoted)).data).toEqual([]);
    const { data: full } = await svc.from("votes").select("count").eq("event_id", r3.id).eq("voter_member_id", voted);
    expect(full!.reduce((a, v) => a + v.count, 0)).toBe(r3.vote_budget);
  });

  it("actives are the real roster, with NIBs flagged and e-board positions labeled", async () => {
    expect(LIMITS.actives.max).toBe(ROSTER.length);
    type ActiveRow = {
      persona_key: string | null;
      label: string | null;
      email: string;
      profiles: { full_name: string; preferred_name: string | null; pronouns: string | null; phone: string | null; members: { role: string; is_new_initiate: boolean } };
    };
    const build = async (actives: number) => {
      const id = await newCycle();
      await populate(svc, id, { name: "x", rushees: 10, actives, stage: "registration", seed: 5 }, { photos: false });
      const { data, error } = await svc
        .from("test_personas")
        .select("persona_key, label, email, profiles(full_name, preferred_name, pronouns, phone, members(role, is_new_initiate))")
        .eq("cycle_id", id)
        .eq("kind", "active")
        .order("sort");
      if (error) throw error;
      return data as unknown as ActiveRow[];
    };

    const all = await build(ROSTER.length);
    expect(all.map((a) => a.profiles.full_name).sort()).toEqual(ROSTER.map((a) => a.name).sort());
    for (const a of all) {
      const real = ROSTER.find((r) => r.name === a.profiles.full_name)!;
      expect(a.profiles).toMatchObject({ preferred_name: null, pronouns: null, phone: null, members: { role: "active", is_new_initiate: real.nib } });
      expect(a.email).toMatch(/@dsp\.test$/);
      if (a.persona_key) expect(real.position).toBeNull();
      else expect(a.label).toBe(real.position);
    }
    expect(all.filter((a) => a.profiles.members.is_new_initiate)).toHaveLength(15);
    expect(all.filter((a) => !a.persona_key && a.label)).toHaveLength(7);
    expect(all.find((a) => a.persona_key === "active-new-initiate")!.profiles.members.is_new_initiate).toBe(true);

    const few = await build(LIMITS.actives.min);
    expect(few).toHaveLength(LIMITS.actives.min);
    expect(new Set(few.map((a) => a.profiles.full_name)).size).toBe(few.length);
  });

  it("the same seed gives the same people", async () => {
    const names = async (seed: number) => {
      const id = await newCycle();
      await populate(svc, id, { name: "x", rushees: 12, actives: 5, stage: "registration", seed }, { photos: false });
      const { data } = await svc.from("test_personas").select("sort, profiles(full_name)").eq("cycle_id", id).order("sort");
      return (data as unknown as { profiles: { full_name: string | null } }[]).map((r) => r.profiles.full_name);
    };
    const a = await names(42);
    expect(await names(42)).toEqual(a);
    expect(await names(43)).not.toEqual(a);
  });

  it("a cut and its release are separate stages, through to Aftermath", async () => {
    const id = await newCycle();
    const first = await populate(svc, id, { name: "x", rushees: 40, actives: 12, stage: "cut1", seed: 9 }, { photos: false });
    expect(first.released).toEqual([]);
    const people = async () => {
      const { data } = await svc.from("rushees").select("id, rushee_pipeline(internal_status, current_round, cut_after_round), rushee_releases(released_status, released_round)").eq("cycle_id", id);
      return data!.map((r) => ({ id: r.id, p: r.rushee_pipeline!, r: r.rushee_releases! }));
    };
    const count = (rows: Awaited<ReturnType<typeof people>>, status: string) => rows.filter((x) => x.r.released_status === status).length;
    const emails = async () => (await svc.from("email_log").select("id", { count: "exact", head: true }).eq("cycle_id", id)).count;

    // Cut 1 made: the pipeline moved, and nothing was released.
    let now = await people();
    const out1 = now.filter((x) => x.p.internal_status === "cut");
    expect(out1.length).toBeGreaterThan(0);
    expect(count(now, "registered")).toBe(40);
    expect(await emails()).toBe(0);

    const rel = await setStage(svc, id, "release1");
    expect(rel.released).toHaveLength(1);
    now = await people();
    for (const x of now) expect(x.r).toEqual(x.p.internal_status === "cut" ? { released_status: "not_moving_forward", released_round: 2 } : { released_status: "invited_next_round", released_round: 3 });
    expect(await emails()).toBe(40);

    const cut2 = await setStage(svc, id, "cut2");
    expect(cut2.released).toEqual([]);
    expect(cut2.votes, "Round 3 was voted on before Cut 2").toBeGreaterThan(0);
    now = await people();
    expect(count(now, "application_open")).toBe(0);
    const in1 = 40 - out1.length;
    expect(cut2.cuts).toEqual([{ cut: 2, advanced: expect.any(Number), out: expect.any(Number) }]);
    expect(cut2.cuts[0].advanced + cut2.cuts[0].out).toBe(in1);

    const end = await setStage(svc, id, "aftermath");
    expect(end.released).toHaveLength(1);
    now = await people();
    const on = now.filter((x) => x.r.released_status === "application_open");
    expect(on).toHaveLength(cut2.cuts[0].advanced);
    for (const x of on) expect([x.r.released_round, x.p.current_round, x.p.internal_status]).toEqual([4, 4, "active"]);
    expect(await emails()).toBe(40 + in1);

    // Aftermath is live: code only, and only for people who are still in.
    const { data: r4 } = await svc.from("events").select("id, checkin_open, voting_state").eq("cycle_id", id).eq("round_number", 4).single();
    expect([r4!.checkin_open, r4!.voting_state]).toEqual([true, "not_started"]);
    const { data: here } = await svc.from("check_ins").select("rushee_id, photo_path").eq("event_id", r4!.id);
    expect(here!.length).toBeGreaterThan(0);
    for (const c of here!) {
      expect(c.photo_path).toBeNull();
      expect(on.map((x) => x.id)).toContain(c.rushee_id);
    }

    // The scenarios hold.
    const status = async (key: string) => now.find((x) => x.id === rusheeIds[key])!.r.released_status;
    const rusheeIds: Record<string, string> = {};
    for (const key of ["rushee-typical", "rushee-strong", "rushee-cut", "rushee-cut2"]) rusheeIds[key] = await rusheeOf(await personaByKey(id, key));
    expect(await Promise.all(Object.keys(rusheeIds).map(status))).toEqual(["application_open", "application_open", "not_moving_forward", "not_moving_forward"]);
    expect(now.find((x) => x.id === rusheeIds["rushee-cut2"])!.p.cut_after_round).toBe(3);
  });

  it("a cut an admin made by hand is kept when the stage moves on", async () => {
    const id = await createTestCycle(admin, { stage: "round2", rushees: 12, actives: 6 });
    made.push(id);
    const r2 = (await svc.from("events").select("id").eq("cycle_id", id).eq("round_number", 2).single()).data!.id;
    expect((await admin.client.rpc("close_voting", { p_event_id: r2 })).error).toBeNull();
    const tally = async () => (await admin.client.rpc("event_tallies", { p_event_id: r2 })).data!.reduce((n, t) => n + t.total, 0);
    const before = await tally();
    const board = (await admin.client.rpc("cut_board", { p_cut: 1 })).data!;
    const keep = board.slice(0, 3).map((b) => b.rushee_id);
    expect((await admin.client.rpc("make_cut", { p_cut: 1, p_advance: keep, p_by_hand: board.map((b) => b.rushee_id), p_revision: 0 })).error).toBeNull();
    await setStage(svc, id, "release1");
    expect(await tally(), "votes after the close are final").toBe(before);
    const { data } = await svc.from("rushees").select("id, rushee_releases(released_round)").eq("cycle_id", id);
    expect(data!.filter((r) => r.rushee_releases!.released_round === 3).map((r) => r.id).sort()).toEqual([...keep].sort());
  });

  it("simulate adds to the live round, and stages never go backwards", async () => {
    const id = await newCycle();
    await populate(svc, id, { name: "x", rushees: 20, actives: 6, stage: "round1", seed: 3 }, { photos: false });
    const r1 = (await svc.from("events").select("id").eq("cycle_id", id).eq("round_number", 1).single()).data!.id;
    const count = async () => (await svc.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", r1)).count ?? 0;
    const before = await count();
    await simulateLive(svc, id);
    await simulateLive(svc, id);
    expect(await count()).toBeGreaterThan(before);
    // Registration is done before rush, so it is closed from Round 1 on.
    expect((await svc.from("cycles").select("registration_open").eq("id", id).single()).data!.registration_open).toBe(false);
    await setStage(svc, id, "round2");
    await expect(setStage(svc, id, "round1")).rejects.toThrow(/only move forward/);
  });
});

// Phase 1 access tests: cycles, events, registration, the rushee split, photos,
// and the read side of check_ins and votes.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  REGISTRATION,
  TINY_JPEG,
  actAs,
  createMember,
  createRushee,
  createUser,
  inRollback,
  openActiveCycle,
  publicTables,
  serviceClient,
  visibleRows,
  type Client,
} from "../helpers";

type Rushee = Awaited<ReturnType<typeof createRushee>>;
type MemberUser = Awaited<ReturnType<typeof createMember>>;

let cycleId: string;
let pastCycle: { id: string; eventId: string; rusheeId: string; userId: string };

async function uploadPhoto(client: Client, path: string) {
  return client.storage.from("photos").upload(path, TINY_JPEG, { contentType: "image/jpeg" });
}

// A closed cycle with one event and one rushee, written by the service role.
async function makePastCycle() {
  const svc = serviceClient();
  const { data: cycle } = await svc
    .from("cycles")
    .insert({ name: `Past ${randomUUID().slice(0, 6)}`, status: "closed" })
    .select("id")
    .single();
  const { data: event } = await svc
    .from("events")
    .insert({ cycle_id: cycle!.id, round_number: 1, name: "Old event" })
    .select("id")
    .single();
  const user = await createUser();
  const { data: rushee } = await svc
    .from("rushees")
    .insert({ cycle_id: cycle!.id, user_id: user.id, year: "Third year", major: "History" })
    .select("id")
    .single();
  await svc.from("rushee_pipeline").insert({ rushee_id: rushee!.id });
  return { id: cycle!.id, eventId: event!.id, rusheeId: rushee!.id, userId: user.id };
}

async function activeEvents() {
  const { data } = await serviceClient()
    .from("events")
    .select("id, round_number")
    .eq("cycle_id", cycleId)
    .order("round_number");
  return data!;
}

beforeAll(async () => {
  cycleId = (await openActiveCycle()).id;
  pastCycle = await makePastCycle();
});

describe("registration", () => {
  it("a signed in user with no role can see whether registration is open, and nothing else", async () => {
    const user = await createUser();
    const { data } = await user.client.rpc("registration_status");
    expect(data).toEqual([expect.objectContaining({ cycle_id: cycleId, registration_open: true })]);
    expect(await visibleRows(user.client, "cycles")).toEqual([]);
    expect(await visibleRows(user.client, "events")).toEqual([]);
  });

  it("registering creates the rushee, a hidden pipeline row and a released 'registered' status", async () => {
    const r = await createRushee();
    const svc = serviceClient();
    const { data: pipeline } = await svc.from("rushee_pipeline").select("*").eq("rushee_id", r.rushee.id).single();
    expect(pipeline).toMatchObject({ current_round: 1, internal_status: "active" });
    const { data: release } = await r.client.from("rushee_releases").select("*").eq("rushee_id", r.rushee.id).single();
    expect(release).toMatchObject({ released_status: "registered", released_round: 2 });
    const { data: profile } = await r.client.from("profiles").select("*").eq("user_id", r.id).single();
    expect(profile).toMatchObject({ full_name: REGISTRATION.p_full_name, phone: REGISTRATION.p_phone });
  });

  it("cannot register twice", async () => {
    const r = await createRushee();
    expect((await r.client.rpc("register_rushee", REGISTRATION)).error).not.toBeNull();
  });

  it("members, including pending ones, cannot register as rushees", async () => {
    for (const status of ["approved", "pending"] as const) {
      const m = await createMember("active", status);
      expect((await m.client.rpc("register_rushee", REGISTRATION)).error, status).not.toBeNull();
    }
  });

  it("a rushee cannot request member access", async () => {
    const r = await createRushee();
    expect((await r.client.rpc("request_active_access", { p_full_name: "Sneaky" })).error).not.toBeNull();
    const { data } = await serviceClient().from("members").select("id").eq("user_id", r.id);
    expect(data).toEqual([]);
  });

  it("is refused when registration is closed", async () => {
    const user = await createUser();
    await inRollback(async (db) => {
      await db.query("update public.cycles set registration_open = false where id = $1", [cycleId]);
      await actAs(db, user.id);
      await expect(
        db.query("select public.register_rushee('A B', null, null, '1', 'First year', 'Math')"),
      ).rejects.toThrow(/not open/);
    });
  });

  it("rejects an invalid year", async () => {
    const user = await createUser();
    const { error } = await user.client.rpc("register_rushee", { ...REGISTRATION, p_year: "Senior++" });
    expect(error).not.toBeNull();
  });
});

describe("rushee", () => {
  let me: Rushee;
  let other: Rushee;

  beforeAll(async () => {
    me = await createRushee();
    other = await createRushee();
    // Give the other rushee a check-in and a vote so there is something to hide.
    const [r1] = await activeEvents();
    const admin = await createMember("admin", "approved");
    await serviceClient().from("check_ins").insert({ event_id: r1.id, rushee_id: other.rushee.id, method: "self" });
    await serviceClient()
      .from("votes")
      .insert({ event_id: r1.id, voter_member_id: admin.member.id, rushee_id: other.rushee.id, count: 1 });
  });

  it("sees only their own rows, the active cycle and its events, and nothing internal", async () => {
    const own: Record<string, (r: Record<string, unknown>) => boolean> = {
      profiles: (r) => r.user_id === me.id,
      rushees: (r) => r.id === me.rushee.id,
      rushee_releases: (r) => r.rushee_id === me.rushee.id,
      check_ins: (r) => r.rushee_id === me.rushee.id,
      cycles: (r) => r.id === cycleId,
    };
    for (const table of await publicTables()) {
      if (table === "events") continue; // checked below, needs explicit columns
      const rows = await visibleRows(me.client, table);
      if (own[table]) {
        expect(rows.every(own[table]), `${table} leaked another row`).toBe(true);
      } else {
        expect(rows, table).toEqual([]);
      }
    }
    const { data: profiles } = await me.client.from("profiles").select("user_id");
    expect(profiles).toEqual([{ user_id: me.id }]);
  });

  it("reads active cycle events but never the check-in code", async () => {
    const { data } = await me.client.from("events").select("id, cycle_id");
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((e) => e.cycle_id === cycleId)).toBe(true);
    expect((await me.client.from("events").select("checkin_code")).error).not.toBeNull();
    expect((await me.client.from("events").select("*")).error).not.toBeNull();
  });

  it("cannot read another rushee's profile, record, status or check-ins by id", async () => {
    expect((await me.client.from("profiles").select("*").eq("user_id", other.id)).data).toEqual([]);
    expect((await me.client.from("rushees").select("*").eq("id", other.rushee.id)).data).toEqual([]);
    expect((await me.client.from("rushee_releases").select("*").eq("rushee_id", other.rushee.id)).data).toEqual([]);
    expect((await me.client.from("check_ins").select("*").eq("rushee_id", other.rushee.id)).data).toEqual([]);
  });

  it("cannot read the pipeline, votes, templates or tallies", async () => {
    expect(await visibleRows(me.client, "rushee_pipeline")).toEqual([]);
    expect(await visibleRows(me.client, "votes")).toEqual([]);
    expect(await visibleRows(me.client, "status_templates")).toEqual([]);
    const [r1] = await activeEvents();
    expect((await me.client.rpc("event_tallies", { p_event_id: r1.id })).data ?? []).toEqual([]);
    expect((await me.client.rpc("event_participation", { p_event_id: r1.id })).data ?? []).toEqual([]);
  });

  it("cannot read a past cycle, even their own old record's events", async () => {
    expect((await me.client.from("cycles").select("id").eq("id", pastCycle.id)).data).toEqual([]);
    expect((await me.client.from("events").select("id").eq("id", pastCycle.eventId)).data).toEqual([]);
  });

  it("cannot write their status, pipeline, record, check-ins or votes directly", async () => {
    const svc = serviceClient();
    await me.client.from("rushee_releases").update({ released_status: "final_decision" }).eq("rushee_id", me.rushee.id);
    await me.client.from("rushee_pipeline").update({ internal_status: "bid" }).eq("rushee_id", me.rushee.id);
    await me.client.from("rushees").update({ major: "Hacked" }).eq("id", me.rushee.id);
    const [r1] = await activeEvents();
    expect(
      (await me.client.from("check_ins").insert({ event_id: r1.id, rushee_id: me.rushee.id })).error,
    ).not.toBeNull();
    expect(
      (await me.client.from("votes").insert({ event_id: r1.id, voter_member_id: me.id, rushee_id: me.rushee.id, count: 1 }))
        .error,
    ).not.toBeNull();

    const { data: release } = await svc.from("rushee_releases").select("released_status").eq("rushee_id", me.rushee.id).single();
    expect(release!.released_status).toBe("registered");
    const { data: pipeline } = await svc.from("rushee_pipeline").select("internal_status").eq("rushee_id", me.rushee.id).single();
    expect(pipeline!.internal_status).toBe("active");
    const { data: row } = await svc.from("rushees").select("major").eq("id", me.rushee.id).single();
    expect(row!.major).toBe(REGISTRATION.p_major);
  });

  it("cannot change cycle settings or events", async () => {
    await me.client.from("cycles").update({ registration_open: false }).eq("id", cycleId);
    const { data } = await serviceClient().from("cycles").select("registration_open").eq("id", cycleId).single();
    expect(data!.registration_open).toBe(true);
    expect((await me.client.rpc("create_cycle", { p_name: "Mine" })).error).not.toBeNull();
  });

  it("can edit their own profile through the function", async () => {
    const { error } = await me.client.rpc("update_my_rushee_profile", { ...REGISTRATION, p_major: "Statistics" });
    expect(error).toBeNull();
    const { data } = await me.client.from("rushees").select("major").eq("id", me.rushee.id).single();
    expect(data!.major).toBe("Statistics");
  });

  it("cannot edit their profile once Round 3 has started", async () => {
    await inRollback(async (db) => {
      await db.query(
        "update public.events set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where cycle_id = $1 and round_number = 3",
        [cycleId],
      );
      await actAs(db, me.id);
      await db.query("savepoint s");
      await expect(
        db.query("select public.update_my_rushee_profile('A', null, null, '1', 'First year', 'Math')"),
      ).rejects.toThrow(/closed/);
      await db.query("rollback to savepoint s");
      await expect(
        db.query(
          "insert into storage.objects (bucket_id, name) values ('photos', $1)",
          [`${cycleId}/${me.rushee.id}/registration-late.jpg`],
        ),
      ).rejects.toThrow();
    });
  });
});

describe("photos bucket", () => {
  let me: Rushee;
  let other: Rushee;
  let active: MemberUser;
  let pending: MemberUser;
  const otherPath = () => `${cycleId}/${other.rushee.id}/registration-${randomUUID().slice(0, 8)}.jpg`;
  let otherPhoto: string;
  let myPhoto: string;

  beforeAll(async () => {
    me = await createRushee();
    other = await createRushee();
    active = await createMember("active", "approved");
    pending = await createMember("active", "pending");
    otherPhoto = otherPath();
    expect((await uploadPhoto(other.client, otherPhoto)).error).toBeNull();
    myPhoto = `${cycleId}/${me.rushee.id}/registration-${randomUUID().slice(0, 8)}.jpg`;
    expect((await uploadPhoto(me.client, myPhoto)).error).toBeNull();
  });

  it("a rushee can upload, register and download their own photo", async () => {
    const { error } = await me.client.rpc("set_my_registration_photo", { p_path: myPhoto });
    expect(error).toBeNull();
    const { data } = await me.client.storage.from("photos").createSignedUrl(myPhoto, 60);
    expect(data?.signedUrl).toBeTruthy();
  });

  it("a rushee cannot upload into another rushee's folder or outside the registration name", async () => {
    expect((await uploadPhoto(me.client, otherPath())).error).not.toBeNull();
    expect((await uploadPhoto(me.client, `${cycleId}/${me.rushee.id}/checkin-x.jpg`)).error).not.toBeNull();
    expect((await uploadPhoto(me.client, `${pastCycle.id}/${me.rushee.id}/registration-x.jpg`)).error).not.toBeNull();
  });

  it("a rushee cannot read another rushee's photo", async () => {
    expect((await me.client.storage.from("photos").download(otherPhoto)).error).not.toBeNull();
    const { data } = await me.client.storage.from("photos").createSignedUrl(otherPhoto, 60);
    expect(data?.signedUrl).toBeFalsy();
    const { data: list } = await me.client.storage.from("photos").list(`${cycleId}/${other.rushee.id}`);
    expect(list ?? []).toEqual([]);
  });

  it("a rushee cannot point their record at someone else's photo", async () => {
    const { error } = await me.client.rpc("set_my_registration_photo", { p_path: otherPhoto });
    expect(error).not.toBeNull();
  });

  it("an active can read any photo in the active cycle but cannot upload", async () => {
    expect((await active.client.storage.from("photos").download(otherPhoto)).error).toBeNull();
    expect((await uploadPhoto(active.client, otherPath())).error).not.toBeNull();
  });

  it("an active cannot delete photos", async () => {
    await active.client.storage.from("photos").remove([otherPhoto]);
    expect((await serviceClient().storage.from("photos").download(otherPhoto)).error).toBeNull();
  });

  it("pending members and users with no role cannot read photos", async () => {
    const plain = await createUser();
    expect((await pending.client.storage.from("photos").download(otherPhoto)).error).not.toBeNull();
    expect((await plain.client.storage.from("photos").download(otherPhoto)).error).not.toBeNull();
  });

  it("the bucket is private", async () => {
    const { data } = await serviceClient().storage.getBucket("photos");
    expect(data!.public).toBe(false);
  });
});

describe("approved active", () => {
  let active: MemberUser;
  let rushee: Rushee;

  beforeAll(async () => {
    active = await createMember("active", "approved");
    rushee = await createRushee();
  });

  it("reads rushees, their profiles, pipeline and releases in the active cycle", async () => {
    expect((await active.client.from("rushees").select("id").eq("id", rushee.rushee.id)).data).toHaveLength(1);
    expect((await active.client.from("profiles").select("user_id").eq("user_id", rushee.id)).data).toHaveLength(1);
    expect((await active.client.from("rushee_pipeline").select("rushee_id").eq("rushee_id", rushee.rushee.id)).data)
      .toHaveLength(1);
    expect((await active.client.from("rushee_releases").select("rushee_id").eq("rushee_id", rushee.rushee.id)).data)
      .toHaveLength(1);
  });

  it("cannot read anything from a past cycle", async () => {
    expect((await active.client.from("cycles").select("id").eq("id", pastCycle.id)).data).toEqual([]);
    expect((await active.client.from("events").select("id").eq("id", pastCycle.eventId)).data).toEqual([]);
    expect((await active.client.from("rushees").select("id").eq("id", pastCycle.rusheeId)).data).toEqual([]);
    expect((await active.client.from("rushee_pipeline").select("rushee_id").eq("rushee_id", pastCycle.rusheeId)).data)
      .toEqual([]);
    expect((await active.client.from("profiles").select("user_id").eq("user_id", pastCycle.userId)).data).toEqual([]);
  });

  it("cannot read status templates or check-in codes", async () => {
    expect(await visibleRows(active.client, "status_templates")).toEqual([]);
    expect((await active.client.from("events").select("checkin_code")).error).not.toBeNull();
  });

  it("cannot change cycles, events or templates, or run admin cycle functions", async () => {
    const [r1] = await activeEvents();
    await active.client.from("events").update({ name: "Hacked" }).eq("id", r1.id);
    const { data } = await serviceClient().from("events").select("name").eq("id", r1.id).single();
    expect(data!.name).not.toBe("Hacked");
    expect((await active.client.from("events").insert({ cycle_id: cycleId, round_number: 1, name: "X" })).error)
      .not.toBeNull();
    expect((await active.client.rpc("create_cycle", { p_name: "X" })).error).not.toBeNull();
    expect((await active.client.rpc("close_cycle", { p_cycle_id: cycleId })).error).not.toBeNull();
    expect((await active.client.rpc("activate_cycle", { p_cycle_id: pastCycle.id })).error).not.toBeNull();
  });

  it("cannot write rushee status or pipeline", async () => {
    await active.client.from("rushee_pipeline").update({ internal_status: "cut" }).eq("rushee_id", rushee.rushee.id);
    await active.client.from("rushee_releases").update({ released_status: "not_moving_forward" }).eq("rushee_id", rushee.rushee.id);
    const svc = serviceClient();
    expect((await svc.from("rushee_pipeline").select("internal_status").eq("rushee_id", rushee.rushee.id).single()).data)
      .toEqual({ internal_status: "active" });
    expect((await svc.from("rushee_releases").select("released_status").eq("rushee_id", rushee.rushee.id).single()).data)
      .toEqual({ released_status: "registered" });
  });
});

describe("votes and tallies", () => {
  it("everyone reads only their own vote rows, admins included", async () => {
    const a = await createMember("active", "approved");
    const b = await createMember("admin", "approved");
    const r = await createRushee();
    const [r1] = await activeEvents();
    await serviceClient().from("votes").insert([
      { event_id: r1.id, voter_member_id: a.member.id, rushee_id: r.rushee.id, count: 2 },
      { event_id: r1.id, voter_member_id: b.member.id, rushee_id: r.rushee.id, count: 1 },
    ]);
    expect((await visibleRows(a.client, "votes")).map((v) => v.voter_member_id)).toEqual([a.member.id]);
    expect((await visibleRows(b.client, "votes")).map((v) => v.voter_member_id)).toEqual([b.member.id]);
  });

  it("no one sees a tally while voting is open; admins see participation only", async () => {
    const active = await createMember("active", "approved");
    const admin = await createMember("admin", "approved");
    const r = await createRushee();
    await inRollback(async (db) => {
      const { rows } = await db.query(
        "update public.events set voting_state = 'open' where cycle_id = $1 and round_number = 1 returning id",
        [cycleId],
      );
      const eventId = rows[0].id;
      await db.query(
        "insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, 3)",
        [eventId, active.member.id, r.rushee.id],
      );

      await actAs(db, active.id);
      expect((await db.query("select * from public.event_tallies($1)", [eventId])).rows).toEqual([]);
      expect((await db.query("select * from public.event_participation($1)", [eventId])).rows).toEqual([]);

      await actAs(db, admin.id);
      expect((await db.query("select * from public.event_tallies($1)", [eventId])).rows).toEqual([]);
      const { rows: part } = await db.query("select * from public.event_participation($1)", [eventId]);
      expect(part[0].voters).toBeGreaterThanOrEqual(1);
    });
  });

  it("after close, members see totals per rushee and never who voted", async () => {
    const active = await createMember("active", "approved");
    const r = await createRushee();
    await inRollback(async (db) => {
      const { rows } = await db.query(
        "update public.events set voting_state = 'closed' where cycle_id = $1 and round_number = 1 returning id",
        [cycleId],
      );
      const eventId = rows[0].id;
      await db.query(
        "insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, 2)",
        [eventId, active.member.id, r.rushee.id],
      );
      await actAs(db, active.id);
      const { rows: tally } = await db.query("select * from public.event_tallies($1) where rushee_id = $2", [
        eventId,
        r.rushee.id,
      ]);
      expect(tally).toEqual([{ rushee_id: r.rushee.id, total: 2 }]);
      expect(Object.keys(tally[0])).not.toContain("voter_member_id");
    });
  });

  it("an active cannot read tallies from a past cycle", async () => {
    const active = await createMember("active", "approved");
    await inRollback(async (db) => {
      await db.query("update public.events set voting_state = 'closed' where id = $1", [pastCycle.eventId]);
      await actAs(db, active.id);
      expect((await db.query("select * from public.event_tallies($1)", [pastCycle.eventId])).rows).toEqual([]);
    });
  });
});

describe("admin cycle setup", () => {
  let admin: MemberUser;

  beforeAll(async () => {
    admin = await createMember("admin", "approved");
  });

  it("create_cycle makes a draft with five events and six templates, and is audited", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      const { rows } = await db.query("select * from public.create_cycle('Spring Test')");
      const id = rows[0].id;
      expect(rows[0].status).toBe("draft");
      expect((await db.query("select count(*)::int as n from public.events where cycle_id = $1", [id])).rows[0].n).toBe(5);
      expect(
        (await db.query("select count(*)::int as n from public.status_templates where cycle_id = $1", [id])).rows[0].n,
      ).toBe(6);
      const { rows: log } = await db.query(
        "select actor_user_id from public.audit_log where action = 'cycle.create' and target_id = $1",
        [id],
      );
      expect(log).toEqual([{ actor_user_id: admin.id }]);
    });
  });

  it("only one cycle can be active", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      const { rows } = await db.query("select * from public.create_cycle('Another')");
      await expect(db.query("select public.activate_cycle($1)", [rows[0].id])).rejects.toThrow(/Close the current/);
    });
  });

  it("closing then activating switches cycles, both audited", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      const { rows } = await db.query("select * from public.create_cycle('Next one')");
      await db.query("select public.close_cycle($1)", [cycleId]);
      await db.query("select public.activate_cycle($1)", [rows[0].id]);
      const { rows: log } = await db.query(
        "select action from public.audit_log where action in ('cycle.close', 'cycle.activate') and actor_user_id = $1 order by created_at",
        [admin.id],
      );
      expect(log.map((l) => l.action)).toEqual(["cycle.close", "cycle.activate"]);
    });
  });

  it("can edit events and templates, and read past cycles", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      const { rowCount } = await db.query(
        "update public.events set location = 'Royce Hall' where cycle_id = $1 and round_number = 4",
        [cycleId],
      );
      expect(rowCount).toBe(1);
      const { rows } = await db.query("select id from public.cycles where id = $1", [pastCycle.id]);
      expect(rows).toHaveLength(1);
    });
  });

  it("cannot change event voting state or check-in code directly", async () => {
    const [r1] = await activeEvents();
    expect((await admin.client.from("events").update({ voting_state: "open" }).eq("id", r1.id)).error).not.toBeNull();
    expect((await admin.client.from("events").update({ checkin_code: "ABCD" }).eq("id", r1.id)).error).not.toBeNull();
  });

  it("cannot read individual votes from other members", async () => {
    const rows = await visibleRows(admin.client, "votes");
    expect(rows.every((v) => v.voter_member_id === admin.member.id)).toBe(true);
  });
});

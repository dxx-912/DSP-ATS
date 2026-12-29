// Check-in: only with the right code, only while open, only for released rounds,
// and only admins can open it or see the code.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createMember, createRushee, createUser, inRollback, openActiveCycle, serviceClient } from "../helpers";
import type pg from "pg";

let cycleId: string;
let rushee: Awaited<ReturnType<typeof createRushee>>;
let active: Awaited<ReturnType<typeof createMember>>;
let admin: Awaited<ReturnType<typeof createMember>>;
let stranger: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  cycleId = (await openActiveCycle()).id;
  [rushee, active, admin, stranger] = await Promise.all([
    createRushee(),
    createMember("active", "approved"),
    createMember("admin", "approved"),
    createUser(),
  ]);
});

// Everything below changes the shared active cycle, so it runs in rolled back transactions.
async function openRound(db: pg.Client, round: number, code = "TEST42") {
  await db.query("update public.events set checkin_open = false where cycle_id = $1", [cycleId]);
  const { rows } = await db.query(
    "update public.events set checkin_open = true, checkin_code = $3 where cycle_id = $1 and round_number = $2 returning id",
    [cycleId, round, code],
  );
  return rows[0].id as string;
}
async function refused(db: pg.Client, sql: string, params: unknown[], message: RegExp) {
  await db.query("savepoint s");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.query("rollback to savepoint s");
}
const CHECK_IN = "select public.check_in($1, $2) as is_new";
const selfiePath = (round: number, id = rushee.rushee.id) => `${cycleId}/${id}/checkin-${round}-${randomUUID().slice(0, 8)}.jpg`;
// A stored selfie, the way the server leaves one before it calls check_in.
async function upload(db: pg.Client, path: string) {
  await db.query("insert into storage.objects (bucket_id, name) values ('photos', $1)", [path]);
  return path;
}
const release = (db: pg.Client, round: number, status = "invited_next_round") =>
  db.query("update public.rushee_releases set released_round = $2, released_status = $3 where rushee_id = $1", [rushee.rushee.id, round, status]);

describe("rushee check-in", () => {
  it("works with the open event's code, in any case, and twice is harmless", async () => {
    await inRollback(async (db) => {
      const eventId = await openRound(db, 1);
      const selfie = await upload(db, selfiePath(1));
      await actAs(db, rushee.id);
      expect((await db.query(CHECK_IN, [" test42 ", selfie])).rows).toEqual([{ is_new: true }]);
      expect((await db.query(CHECK_IN, ["TEST42", null])).rows).toEqual([{ is_new: false }]);
      const { rows } = await db.query("select event_id, method, checked_in_by, photo_path from public.check_ins where rushee_id = $1", [rushee.rushee.id]);
      expect(rows).toEqual([{ event_id: eventId, method: "self", checked_in_by: null, photo_path: selfie }]);
    });
  });

  it("Rounds 1 to 3 refuse the code without a selfie, and a selfie without the code", async () => {
    for (const round of [1, 2, 3]) {
      await inRollback(async (db) => {
        await release(db, 3);
        await openRound(db, round);
        const selfie = await upload(db, selfiePath(round));
        await actAs(db, rushee.id);
        await refused(db, CHECK_IN, ["TEST42", null], /selfie required/i);
        await refused(db, "select public.check_in('TEST42')", [], /selfie required/i);
        await refused(db, CHECK_IN, ["WRONG2", selfie], /wrong or expired/i);
        await refused(db, CHECK_IN, [null, selfie], /wrong or expired/i);
        expect((await db.query("select 1 from public.check_ins where rushee_id = $1", [rushee.rushee.id])).rowCount).toBe(0);
        await db.query(CHECK_IN, ["TEST42", selfie]);
        expect((await db.query("select 1 from public.check_ins where rushee_id = $1", [rushee.rushee.id])).rowCount).toBe(1);
      });
    }
  });

  it("the selfie must be a stored file, their own, and from this round", async () => {
    await inRollback(async (db) => {
      const other = await createRushee();
      await openRound(db, 2);
      const registration = await upload(db, `${cycleId}/${rushee.rushee.id}/registration-a1.jpg`);
      const wrong = [
        selfiePath(2), // never uploaded
        await upload(db, selfiePath(1)), // last night's
        await upload(db, selfiePath(2, other.rushee.id)), // someone else's
        registration,
        "",
        "x",
      ];
      await actAs(db, rushee.id);
      for (const path of wrong) await refused(db, CHECK_IN, ["TEST42", path], /selfie required/i);
    });
  });

  it("the table itself refuses a self check-in without a selfie, even for the server", async () => {
    const { data: events } = await serviceClient().from("events").select("id, round_number").eq("cycle_id", cycleId).order("round_number");
    for (const e of events!) {
      const { error } = await serviceClient().from("check_ins").insert({ event_id: e.id, rushee_id: rushee.rushee.id, method: "self" });
      if (e.round_number <= 3) expect(error?.message, e.round_number + "").toMatch(/selfie required/i);
      if (e.round_number === 5) expect(error?.message).toMatch(/no check-in/i);
      if (e.round_number === 4) {
        expect(error).toBeNull();
        await serviceClient().from("check_ins").delete().eq("event_id", e.id).eq("rushee_id", rushee.rushee.id);
      }
    }
  });

  it("Round 4 takes the code only, and keeps no photo", async () => {
    await inRollback(async (db) => {
      await release(db, 4);
      await openRound(db, 4);
      await actAs(db, rushee.id);
      await refused(db, CHECK_IN, ["WRONG2", null], /wrong or expired/i);
      await db.query(CHECK_IN, ["TEST42", null]);
      const { rows } = await db.query("select method, photo_path from public.check_ins where rushee_id = $1", [rushee.rushee.id]);
      expect(rows).toEqual([{ method: "self", photo_path: null }]);
    });
  });

  it("refuses a wrong code, and the right code once check-in closes", async () => {
    await inRollback(async (db) => {
      const eventId = await openRound(db, 1);
      await db.query("savepoint open");
      await actAs(db, rushee.id);
      await refused(db, CHECK_IN, ["WRONG2", null], /wrong or expired/i);
      await refused(db, CHECK_IN, [null, null], /wrong or expired/i);
      await db.query("rollback to savepoint open");
      await db.query("update public.events set checkin_open = false where id = $1", [eventId]);
      await actAs(db, rushee.id);
      await refused(db, CHECK_IN, ["TEST42", null], /wrong or expired/i);
    });
  });

  it("refuses a round they have not been released into, with no hint about an unreleased cut", async () => {
    await inRollback(async (db) => {
      await openRound(db, 3);
      await db.query("savepoint before");
      const messages: string[] = [];
      for (const status of ["active", "cut"]) {
        await db.query("update public.rushee_pipeline set internal_status = $2, current_round = 3 where rushee_id = $1", [rushee.rushee.id, status]);
        await actAs(db, rushee.id);
        messages.push(await db.query(CHECK_IN, ["TEST42", null]).then(() => "ok", (e: Error) => e.message));
        await db.query("rollback to savepoint before");
      }
      expect(messages[0]).toMatch(/not on the list/i);
      expect(messages[1]).toBe(messages[0]);
    });
  });

  it("works for Round 3 once released, and not after a released cut", async () => {
    await inRollback(async (db) => {
      await openRound(db, 3);
      await db.query("update public.rushee_releases set released_round = 3, released_status = 'invited_next_round' where rushee_id = $1", [rushee.rushee.id]);
      await db.query("savepoint before");
      const selfie = await upload(db, selfiePath(3));
      await actAs(db, rushee.id);
      await db.query(CHECK_IN, ["TEST42", selfie]);
      await db.query("rollback to savepoint before");
      await db.query("update public.rushee_releases set released_status = 'not_moving_forward' where rushee_id = $1", [rushee.rushee.id]);
      await actAs(db, rushee.id);
      await refused(db, CHECK_IN, ["TEST42", null], /not on the list/i);
    });
  });

  it("is only for registered rushees", async () => {
    await inRollback(async (db) => {
      await openRound(db, 1);
      await db.query("savepoint before");
      for (const id of [stranger.id, active.id, admin.id]) {
        await actAs(db, id);
        await refused(db, CHECK_IN, ["TEST42", null], /register first/i);
        await db.query("rollback to savepoint before");
      }
    });
  });

  it("does not accept a code from another cycle", async () => {
    await inRollback(async (db) => {
      await db.query("update public.events set checkin_open = false where cycle_id = $1", [cycleId]);
      const { rows } = await db.query("insert into public.cycles (name, status, is_test) values ($1, 'active', true) returning id", [`Other ${randomUUID().slice(0, 6)}`]);
      await db.query("insert into public.events (cycle_id, round_number, name, checkin_open, checkin_code) values ($1, 1, 'Other', true, 'OTHER2')", [rows[0].id]);
      await actAs(db, rushee.id);
      await refused(db, CHECK_IN, ["OTHER2", null], /wrong or expired/i);
    });
  });
});

describe("admin check-in controls", () => {
  it("check-in cannot be opened for Bid Interviews", async () => {
    await inRollback(async (db) => {
      const { rows } = await db.query("select id from public.events where cycle_id = $1 and round_number = 5", [cycleId]);
      await actAs(db, admin.id);
      await refused(db, "select public.set_check_in_open($1, true)", [rows[0].id], /no check-in/i);
    });
  });

  it("rushees, actives and strangers cannot open check-in, change the code or read it", async () => {
    const { data: event } = await serviceClient().from("events").select("id").eq("cycle_id", cycleId).eq("round_number", 1).single();
    for (const u of [rushee, active, stranger]) {
      expect((await u.client.rpc("set_check_in_open", { p_event_id: event!.id, p_open: true })).error).not.toBeNull();
      expect((await u.client.rpc("rotate_check_in_code", { p_event_id: event!.id })).error).not.toBeNull();
      expect((await u.client.rpc("get_check_in_code", { p_event_id: event!.id })).error).not.toBeNull();
      expect((await u.client.from("events").select("checkin_code")).error).not.toBeNull();
    }
  });

  it("an admin opens one event at a time, can change the code, and it is audited", async () => {
    await inRollback(async (db) => {
      const r1 = await openRound(db, 1, "OLD234");
      const { rows } = await db.query("update public.events set checkin_code = null where cycle_id = $1 and round_number = 2 returning id", [cycleId]);
      const r2 = rows[0].id as string;
      await actAs(db, admin.id);
      const code = async (id: string) => (await db.query("select public.get_check_in_code($1) as c", [id])).rows[0].c as string | null;
      await db.query("select public.set_check_in_open($1, true)", [r2]);
      const first = await code(r2);
      expect(first).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      expect(await code(r1)).toBeNull();
      await db.query("select public.rotate_check_in_code($1)", [r2]);
      expect(await code(r2)).not.toBe(first);
      await db.query("select public.set_check_in_open($1, false)", [r2]);
      expect(await code(r2)).toBeNull();
      await refused(db, "select public.rotate_check_in_code($1)", [r2], /not open/i);
      const { rows: log } = await db.query("select action from public.audit_log where actor_user_id = $1 and target_id = $2", [admin.id, r2]);
      expect(log.map((l) => l.action).sort()).toEqual(["check_in.close", "check_in.open", "check_in.rotate_code"]);
    });
  });
});

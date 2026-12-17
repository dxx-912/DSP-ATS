// Manual check-in by name: admins and the door actives an admin picks, nobody else,
// and one message when someone cannot check in.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createMember, createRushee, createUser, inRollback, openActiveCycle, serviceClient } from "../helpers";

let cycleId: string;
let rushee: Awaited<ReturnType<typeof createRushee>>;
let door: Awaited<ReturnType<typeof createMember>>;
let active: Awaited<ReturnType<typeof createMember>>;
let pending: Awaited<ReturnType<typeof createMember>>;
let admin: Awaited<ReturnType<typeof createMember>>;
let stranger: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  cycleId = (await openActiveCycle()).id;
  [rushee, door, active, pending, admin, stranger] = await Promise.all([
    createRushee(),
    createMember("active", "approved"),
    createMember("active", "approved"),
    createMember("active", "pending"),
    createMember("admin", "approved"),
    createUser(),
  ]);
});

const PICK = "select public.set_door_active($1, $2)";
const MANUAL = "select public.manual_check_in($1, $2) as is_new";
const SEARCH = "select * from public.door_search($1, $2)";

async function openRound(db: pg.Client, round: number) {
  await db.query("update public.events set checkin_open = false where cycle_id = $1", [cycleId]);
  const { rows } = await db.query("update public.events set checkin_open = true, checkin_code = 'TEST42' where cycle_id = $1 and round_number = $2 returning id", [cycleId, round]);
  return rows[0].id as string;
}
async function refused(db: pg.Client, sql: string, params: unknown[], message: RegExp) {
  await db.query("savepoint s");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.query("rollback to savepoint s");
}
// Runs fn as each person in turn, undoing what they did.
async function asEach(db: pg.Client, ids: string[], fn: () => Promise<void>) {
  for (const id of ids) {
    await db.query("savepoint person");
    await actAs(db, id);
    await fn();
    await db.query("rollback to savepoint person");
  }
}
const pickDoor = (db: pg.Client) => db.query("insert into public.door_actives (cycle_id, member_id) values ($1, $2)", [cycleId, door.member.id]);

describe("picking door actives", () => {
  it("an admin adds and removes one, and both are logged", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      await db.query(PICK, [door.member.id, true]);
      await db.query(PICK, [door.member.id, true]); // again changes nothing
      expect((await db.query("select member_id from public.door_actives where member_id = $1", [door.member.id])).rowCount).toBe(1);
      await db.query(PICK, [door.member.id, false]);
      expect((await db.query("select member_id from public.door_actives where member_id = $1", [door.member.id])).rowCount).toBe(0);
      const { rows } = await db.query("select action from public.audit_log where actor_user_id = $1 and target_id = $2 order by created_at", [admin.id, door.member.id]);
      expect(rows.map((r) => r.action).sort()).toEqual(["door.add", "door.remove"]);
    });
  });

  it("nobody else can, not even a door active, and not by writing to the table", async () => {
    await inRollback(async (db) => {
      await pickDoor(db);
      await asEach(db, [door.id, active.id, pending.id, rushee.id, stranger.id], async () => {
        await refused(db, PICK, [active.member.id, true], /admin access required/i);
        await refused(db, "insert into public.door_actives (cycle_id, member_id) values ($1, $2)", [cycleId, active.member.id], /permission denied/i);
        await refused(db, "delete from public.door_actives", [], /permission denied/i);
      });
    });
  });

  it("only approved actives of this cycle's world can be picked", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      for (const id of [pending.member.id, randomUUID()]) await refused(db, PICK, [id, true], /approved active/i);
    });
  });

  it("actives see only whether they are picked, others see nothing", async () => {
    await inRollback(async (db) => {
      await pickDoor(db);
      const sees = async (id: string) => {
        await db.query("savepoint p");
        await actAs(db, id);
        const rows = (await db.query("select member_id from public.door_actives where cycle_id = $1 and member_id = $2", [cycleId, door.member.id])).rowCount;
        const can = (await db.query("select public.can_run_door() as can")).rows[0].can;
        await db.query("rollback to savepoint p");
        return [rows, can];
      };
      expect(await sees(door.id)).toEqual([1, true]);
      expect(await sees(admin.id)).toEqual([1, true]);
      for (const id of [active.id, pending.id, rushee.id, stranger.id]) expect(await sees(id)).toEqual([0, false]);
    });
  });
});

describe("manual check-in", () => {
  it("a door active and an admin can check someone in by name, with no selfie", async () => {
    await inRollback(async (db) => {
      await pickDoor(db);
      const eventId = await openRound(db, 1);
      for (const who of [door, admin]) {
        await db.query("savepoint person");
        await actAs(db, who.id);
        const { rows: found } = await db.query(SEARCH, [eventId, "  riley   RUSHEE "]);
        expect(found.length).toBeGreaterThan(0);
        expect(found.every((r) => r.full_name === "Riley Rushee")).toBe(true);
        expect((await db.query(MANUAL, [eventId, rushee.rushee.id])).rows).toEqual([{ is_new: true }]);
        expect((await db.query(MANUAL, [eventId, rushee.rushee.id])).rows).toEqual([{ is_new: false }]);
        const { rows } = await db.query("select method, checked_in_by, photo_path from public.check_ins where event_id = $1 and rushee_id = $2", [eventId, rushee.rushee.id]);
        expect(rows).toEqual([{ method: "manual", checked_in_by: who.member.id, photo_path: null }]);
        await db.query("rollback to savepoint person");
      }
    });
  });

  it("everyone else is refused, including a door active who was revoked", async () => {
    await inRollback(async (db) => {
      await pickDoor(db);
      const eventId = await openRound(db, 1);
      const ids = [active.id, pending.id, rushee.id, stranger.id];
      const blocked = async () => {
        await refused(db, MANUAL, [eventId, rushee.rushee.id], /door access required/i);
        await refused(db, SEARCH, [eventId, "riley"], /door access required/i);
      };
      await asEach(db, ids, blocked);
      await db.query("update public.members set status = 'revoked' where id = $1", [door.member.id]);
      await asEach(db, [door.id], blocked);
    });
  });

  it("being picked for another cycle does not count", async () => {
    await inRollback(async (db) => {
      const { rows } = await db.query("insert into public.cycles (name, status) values ($1, 'closed') returning id", [`Old ${randomUUID().slice(0, 6)}`]);
      await db.query("insert into public.door_actives (cycle_id, member_id) values ($1, $2)", [rows[0].id, door.member.id]);
      const eventId = await openRound(db, 1);
      await actAs(db, door.id);
      await refused(db, MANUAL, [eventId, rushee.rushee.id], /door access required/i);
    });
  });

  it("gives the door the same message whatever the reason", async () => {
    await inRollback(async (db) => {
      await pickDoor(db);
      const eventId = await openRound(db, 3);
      const set = (round: number, status: string, internal: string) => async () => {
        await db.query("update public.rushee_releases set released_round = $2, released_status = $3::public.released_status where rushee_id = $1", [rushee.rushee.id, round, status]);
        await db.query("update public.rushee_pipeline set internal_status = $2::public.rushee_internal_status, current_round = 3, cut_after_round = case when $2 = 'cut' then 2 end where rushee_id = $1", [rushee.rushee.id, internal]);
      };
      const { rows: old } = await db.query("insert into public.cycles (name, status) values ($1, 'closed') returning id", [`Old ${randomUUID().slice(0, 6)}`]);
      const { rows: past } = await db.query("insert into public.rushees (cycle_id, user_id, year, major) values ($1, $2, 'First year', 'Math') returning id", [old[0].id, stranger.id]);
      const reasons: [string, () => Promise<unknown>, string][] = [
        ["advanced, not released", set(2, "registered", "active"), rushee.rushee.id],
        ["cut, not released", set(2, "registered", "cut"), rushee.rushee.id],
        ["cut and released", set(2, "not_moving_forward", "cut"), rushee.rushee.id],
        ["from another cycle", async () => {}, past[0].id],
        ["nobody", async () => {}, randomUUID()],
      ];
      for (const who of [door, admin]) {
        const messages = new Set<string>();
        for (const [, prepare, id] of reasons) {
          await db.query("savepoint reason");
          await prepare();
          await actAs(db, who.id);
          messages.add(await db.query(MANUAL, [eventId, id]).then(() => "checked in", (e: Error) => e.message));
          await db.query("rollback to savepoint reason");
        }
        expect([...messages]).toEqual(["Not on the list for this event"]);
      }
      // Released into the round: allowed.
      await set(3, "invited_next_round", "active")();
      await actAs(db, door.id);
      expect((await db.query(MANUAL, [eventId, rushee.rushee.id])).rows).toEqual([{ is_new: true }]);
    });
  });

  it("only works for the event that is open", async () => {
    await inRollback(async (db) => {
      const eventId = await openRound(db, 1);
      const { rows } = await db.query("select id from public.events where cycle_id = $1 and round_number = 2", [cycleId]);
      await actAs(db, admin.id);
      await refused(db, MANUAL, [rows[0].id, rushee.rushee.id], /not open/i);
      await db.query("select public.set_check_in_open($1, false)", [eventId]);
      await refused(db, MANUAL, [eventId, rushee.rushee.id], /not open/i);
    });
  });

  it("search needs two letters and returns at most 8 people from this cycle", async () => {
    const { data: event } = await serviceClient().from("events").select("id").eq("cycle_id", cycleId).eq("round_number", 1).single();
    const search = async (q: string) => (await admin.client.rpc("door_search", { p_event_id: event!.id, p_query: q })).data!;
    expect(await search("r")).toEqual([]);
    expect(await search("%%")).toEqual([]);
    const found = await search("ri");
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(8);
    const { data: inCycle } = await serviceClient().from("rushees").select("id").eq("cycle_id", cycleId).in("id", found.map((f) => f.rushee_id));
    expect(inCycle).toHaveLength(found.length);
  });
});

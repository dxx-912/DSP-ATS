// Undoing a check-in: admins only, gives votes back, refused once voting has closed.
import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createMember, createRushee, inRollback, openActiveCycle } from "../helpers";

let cycleId: string;
let rushee: Awaited<ReturnType<typeof createRushee>>;
let other: Awaited<ReturnType<typeof createRushee>>;
let door: Awaited<ReturnType<typeof createMember>>;
let active: Awaited<ReturnType<typeof createMember>>;
let pending: Awaited<ReturnType<typeof createMember>>;
let admin: Awaited<ReturnType<typeof createMember>>;

beforeAll(async () => {
  cycleId = (await openActiveCycle()).id;
  [rushee, other, door, active, pending, admin] = await Promise.all([
    createRushee(),
    createRushee(),
    createMember("active", "approved"),
    createMember("active", "approved"),
    createMember("active", "pending"),
    createMember("admin", "approved"),
  ]);
});

const UNDO = "select public.undo_check_in($1, $2) as photo";

// Round 1 with both rushees checked in, and one active's votes split between them.
async function round1(db: pg.Client, voting: "not_started" | "open" | "closed") {
  const { rows } = await db.query("update public.events set voting_state = $2 where cycle_id = $1 and round_number = 1 returning id", [cycleId, voting]);
  const eventId = rows[0].id as string;
  await db.query("insert into public.door_actives (cycle_id, member_id) values ($1, $2)", [cycleId, door.member.id]);
  for (const r of [rushee, other]) {
    await db.query("insert into public.check_ins (event_id, rushee_id, method, photo_path) values ($1, $2, 'self', $3)", [eventId, r.rushee.id, `${cycleId}/${r.rushee.id}/checkin-1-a.jpg`]);
  }
  await db.query("insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, 2), ($1, $2, $4, 1)", [eventId, active.member.id, rushee.rushee.id, other.rushee.id]);
  return eventId;
}
async function refused(db: pg.Client, sql: string, params: unknown[], message: RegExp) {
  await db.query("savepoint s");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.query("rollback to savepoint s");
}
const asOwner = (db: pg.Client) => db.query("reset role");

describe("undo a check-in", () => {
  it("removes the check-in and only their votes, and is logged without a vote count", async () => {
    await inRollback(async (db) => {
      const eventId = await round1(db, "open");
      await actAs(db, admin.id);
      const { rows } = await db.query(UNDO, [eventId, rushee.rushee.id]);
      expect(rows[0].photo).toBe(`${cycleId}/${rushee.rushee.id}/checkin-1-a.jpg`);
      await asOwner(db);
      expect((await db.query("select rushee_id from public.check_ins where event_id = $1 and rushee_id = any($2)", [eventId, [rushee.rushee.id, other.rushee.id]])).rows).toEqual([{ rushee_id: other.rushee.id }]);
      expect((await db.query("select rushee_id, count from public.votes where event_id = $1 and voter_member_id = $2", [eventId, active.member.id])).rows).toEqual([{ rushee_id: other.rushee.id, count: 1 }]);
      const { rows: log } = await db.query("select details from public.audit_log where action = 'check_in.undo' and target_id = $1 and actor_user_id = $2", [rushee.rushee.id, admin.id]);
      expect(log).toHaveLength(1);
      // The count of removed votes would be a tally of an open round.
      expect(Object.keys(log[0].details).sort()).toEqual(["checked_in_at", "event_id", "method"]);
    });
  });

  it("doing it twice changes nothing more", async () => {
    await inRollback(async (db) => {
      const eventId = await round1(db, "open");
      await actAs(db, admin.id);
      await db.query(UNDO, [eventId, rushee.rushee.id]);
      expect((await db.query(UNDO, [eventId, rushee.rushee.id])).rows[0].photo).toBeNull();
      expect((await db.query("select 1 from public.audit_log where action = 'check_in.undo' and target_id = $1 and actor_user_id = $2", [rushee.rushee.id, admin.id])).rowCount).toBe(1);
    });
  });

  it("works before voting opens, and is refused once voting has closed", async () => {
    for (const [state, ok] of [["not_started", true], ["closed", false]] as const) {
      await inRollback(async (db) => {
        const eventId = await round1(db, state);
        await actAs(db, admin.id);
        if (ok) await db.query(UNDO, [eventId, rushee.rushee.id]);
        else await refused(db, UNDO, [eventId, rushee.rushee.id], /Voting has closed for this round/);
        await asOwner(db);
        expect((await db.query("select 1 from public.check_ins where event_id = $1 and rushee_id = $2", [eventId, rushee.rushee.id])).rowCount).toBe(ok ? 0 : 1);
        expect((await db.query("select 1 from public.votes where event_id = $1 and rushee_id = $2", [eventId, rushee.rushee.id])).rowCount).toBe(ok ? 0 : 1);
      });
    }
  });

  it("nobody but an admin can, not even a door active", async () => {
    await inRollback(async (db) => {
      const eventId = await round1(db, "open");
      for (const id of [door.id, active.id, pending.id, rushee.id]) {
        await db.query("savepoint person");
        await actAs(db, id);
        await refused(db, UNDO, [eventId, rushee.rushee.id], /Admin access required/);
        await refused(db, "delete from public.check_ins", [], /permission denied/i);
        await db.query("rollback to savepoint person");
      }
    });
  });

  it("they can be checked in again afterwards", async () => {
    await inRollback(async (db) => {
      const eventId = await round1(db, "open");
      await db.query("update public.events set checkin_open = false where cycle_id = $1", [cycleId]);
      await db.query("update public.events set checkin_open = true, checkin_code = 'TEST42' where id = $1", [eventId]);
      await actAs(db, admin.id);
      await db.query(UNDO, [eventId, rushee.rushee.id]);
      expect((await db.query("select public.manual_check_in($1, $2) as is_new", [eventId, rushee.rushee.id])).rows[0].is_new).toBe(true);
    });
  });
});

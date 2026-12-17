// Voting: the budget, the open round, who can receive votes, and who can see what.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  actAs, createMember, createRushee, createTestCycle, createUser, inRollback, openActiveCycle, personas, runSql, serviceClient,
  type Persona,
} from "../helpers";

const CAST = "select public.cast_votes($1, $2, $3, $4, $5) as r";
const votes = (v: Record<string, number>) => JSON.stringify(Object.entries(v).map(([rushee_id, count]) => ({ rushee_id, count })));

async function refused(db: pg.Client, sql: string, params: unknown[], message: RegExp) {
  await db.query("savepoint s");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.query("rollback to savepoint s");
}
const asOwner = (db: pg.Client) => db.query("reset role");

describe("voting rules", () => {
  let cycleId: string;
  let a: Awaited<ReturnType<typeof createRushee>>;
  let b: Awaited<ReturnType<typeof createRushee>>;
  let absent: Awaited<ReturnType<typeof createRushee>>;
  let active: Awaited<ReturnType<typeof createMember>>;
  let other: Awaited<ReturnType<typeof createMember>>;
  let pending: Awaited<ReturnType<typeof createMember>>;
  let revoked: Awaited<ReturnType<typeof createMember>>;
  let admin: Awaited<ReturnType<typeof createMember>>;
  let stranger: Awaited<ReturnType<typeof createUser>>;

  beforeAll(async () => {
    cycleId = (await openActiveCycle()).id;
    [a, b, absent, active, other, pending, revoked, admin, stranger] = await Promise.all([
      createRushee(), createRushee(), createRushee(),
      createMember("active", "approved"), createMember("active", "approved"), createMember("active", "pending"), createMember("active", "revoked"),
      createMember("admin", "approved"), createUser(),
    ]);
  });

  // Round 1 with a and b checked in. Voting is in the given state.
  async function round1(db: pg.Client, state: "not_started" | "open" | "closed" = "open") {
    await db.query("update public.events set voting_state = 'not_started' where cycle_id = $1", [cycleId]);
    const { rows } = await db.query("update public.events set voting_state = $2, vote_budget = 3 where cycle_id = $1 and round_number = 1 returning id", [cycleId, state]);
    for (const r of [a, b]) await db.query("insert into public.check_ins (event_id, rushee_id, method) values ($1, $2, 'manual')", [rows[0].id, r.rushee.id]);
    return rows[0].id as string;
  }
  async function cast(db: pg.Client, eventId: string, v: Record<string, number>, revision: number, saveId = randomUUID(), voter = active.member.id) {
    return (await db.query(CAST, [eventId, voter, votes(v), revision, saveId])).rows[0].r as { status: string; revision: number; votes: Record<string, number> };
  }

  it("an active can split the budget, put it all on one person, and change it", async () => {
    await inRollback(async (db) => {
      const e = await round1(db);
      await actAs(db, active.id);
      expect(await cast(db, e, { [a.rushee.id]: 2, [b.rushee.id]: 1 }, 0)).toMatchObject({ status: "saved", revision: 1, votes: { [a.rushee.id]: 2, [b.rushee.id]: 1 } });
      expect(await cast(db, e, { [b.rushee.id]: 3 }, 1)).toMatchObject({ status: "saved", revision: 2, votes: { [b.rushee.id]: 3 } });
      expect(await cast(db, e, {}, 2)).toMatchObject({ status: "saved", votes: {} });
    });
  });

  it("the budget holds, however the votes are sent", async () => {
    await inRollback(async (db) => {
      const e = await round1(db);
      await actAs(db, active.id);
      await refused(db, CAST, [e, active.member.id, votes({ [a.rushee.id]: 4 }), 0, randomUUID()], /Over the vote budget/);
      await refused(db, CAST, [e, active.member.id, votes({ [a.rushee.id]: 2, [b.rushee.id]: 2 }), 0, randomUUID()], /Over the vote budget/);
      for (const bad of [
        [{ rushee_id: a.rushee.id, count: 3 }, { rushee_id: a.rushee.id, count: 3 }], // the same person twice
        [{ rushee_id: a.rushee.id, count: 5 }, { rushee_id: b.rushee.id, count: -2 }], // negative to make room
        [{ rushee_id: a.rushee.id, count: 0 }],
        [{ rushee_id: a.rushee.id }],
        [{ count: 1 }],
      ]) await refused(db, CAST, [e, active.member.id, JSON.stringify(bad), 0, randomUUID()], /Invalid votes/);
      for (const bad of ["{}", "null", '"x"', '[{"rushee_id":"x","count":1}]', `[{"rushee_id":"${a.rushee.id}","count":99999999999}]`]) {
        await refused(db, CAST, [e, active.member.id, bad, 0, randomUUID()], /Invalid votes|invalid input|out of range/);
      }
      await refused(db, "insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, 3)", [e, active.member.id, a.rushee.id], /permission denied/i);
      await refused(db, "update public.votes set count = 9", [], /permission denied/i);
      await refused(db, "update public.vote_ballots set revision = 0", [], /permission denied/i);
      await asOwner(db);
      expect((await db.query("select 1 from public.votes where event_id = $1 and voter_member_id = $2", [e, active.member.id])).rowCount).toBe(0);
    });
  });

  it("each round has its own budget", async () => {
    await inRollback(async (db) => {
      const r1 = await round1(db);
      await actAs(db, active.id);
      await cast(db, r1, { [a.rushee.id]: 3 }, 0);
      await asOwner(db);
      await db.query("update public.events set voting_state = 'closed' where id = $1", [r1]);
      const { rows } = await db.query("update public.events set voting_state = 'open' where cycle_id = $1 and round_number = 2 returning id", [cycleId]);
      await db.query("insert into public.check_ins (event_id, rushee_id, method) values ($1, $2, 'manual')", [rows[0].id, a.rushee.id]);
      await actAs(db, active.id);
      expect(await cast(db, rows[0].id, { [a.rushee.id]: 3 }, 0)).toMatchObject({ status: "saved" });
    });
  });

  it("nothing is stored before voting opens or after it closes", async () => {
    for (const state of ["not_started", "closed"] as const) {
      await inRollback(async (db) => {
        const e = await round1(db, state);
        await actAs(db, active.id);
        expect(await cast(db, e, { [a.rushee.id]: 1 }, 0)).toMatchObject({ status: "closed", votes: {} });
        await asOwner(db);
        expect((await db.query("select 1 from public.votes where event_id = $1 and voter_member_id = $2", [e, active.member.id])).rowCount).toBe(0);
      });
    }
  });

  it("only people checked in can receive votes, or those an admin made an exception for", async () => {
    await inRollback(async (db) => {
      const e = await round1(db);
      const toAbsent = [e, active.member.id, votes({ [absent.rushee.id]: 1 }), 0, randomUUID()];
      await actAs(db, active.id);
      await refused(db, CAST, toAbsent, /Not checked in/);
      await refused(db, CAST, [e, active.member.id, votes({ [randomUUID()]: 1 }), 0, randomUUID()], /Not checked in/);
      await asOwner(db);
      await actAs(db, admin.id);
      await db.query("select public.set_vote_exception($1, $2, true)", [e, absent.rushee.id]);
      await asOwner(db);
      await actAs(db, active.id);
      expect(await cast(db, e, { [absent.rushee.id]: 2, [a.rushee.id]: 1 }, 0)).toMatchObject({ status: "saved" });

      // Taking the exception away gives those votes back and leaves the rest.
      await asOwner(db);
      await actAs(db, admin.id);
      await db.query("select public.set_vote_exception($1, $2, false)", [e, absent.rushee.id]);
      await asOwner(db);
      expect((await db.query("select rushee_id, count from public.votes where event_id = $1 and voter_member_id = $2", [e, active.member.id])).rows).toEqual([{ rushee_id: a.rushee.id, count: 1 }]);
      const { rows: log } = await db.query("select action, details from public.audit_log where target_id = $1 and actor_user_id = $2 order by created_at", [absent.rushee.id, admin.id]);
      expect(log.map((l) => l.action).sort()).toEqual(["vote_exception.add", "vote_exception.remove"]);
      expect(Object.keys(log[0].details)).toEqual(["event_id"]);
    });
  });

  it("someone cut earlier cannot receive votes or an exception, and nobody gets one after close", async () => {
    await inRollback(async (db) => {
      await round1(db, "closed");
      const { rows } = await db.query("update public.events set voting_state = 'open' where cycle_id = $1 and round_number = 3 returning id", [cycleId]);
      const r3 = rows[0].id;
      await db.query("insert into public.check_ins (event_id, rushee_id, method) values ($1, $2, 'manual')", [r3, a.rushee.id]);
      await db.query("update public.rushee_pipeline set internal_status = 'cut', cut_after_round = 2 where rushee_id = $1", [a.rushee.id]);
      await actAs(db, active.id);
      await refused(db, CAST, [r3, active.member.id, votes({ [a.rushee.id]: 1 }), 0, randomUUID()], /Not checked in/);
      await asOwner(db);
      await actAs(db, admin.id);
      await refused(db, "select public.set_vote_exception($1, $2, true)", [r3, a.rushee.id], /Not in this round/);
      const r1 = (await db.query("select id from public.events where cycle_id = $1 and round_number = 1", [cycleId])).rows[0].id;
      await refused(db, "select public.set_vote_exception($1, $2, true)", [r1, absent.rushee.id], /Voting has closed/);
    });
  });

  it("only approved actives and admins can vote, and only as themselves", async () => {
    await inRollback(async (db) => {
      const e = await round1(db);
      for (const who of [pending, revoked, a, stranger]) {
        await db.query("savepoint p");
        await actAs(db, who.id);
        await refused(db, CAST, [e, active.member.id, votes({ [a.rushee.id]: 1 }), 0, randomUUID()], /Approved actives only/);
        await db.query("rollback to savepoint p");
      }
      await actAs(db, other.id);
      // A phone still trying to save someone else's ballot.
      await refused(db, CAST, [e, active.member.id, votes({ [a.rushee.id]: 1 }), 0, randomUUID()], /Signed in as someone else/);
      await asOwner(db);
      await actAs(db, admin.id);
      expect(await cast(db, e, { [a.rushee.id]: 1 }, 0, randomUUID(), admin.member.id)).toMatchObject({ status: "saved" });
    });
  });

  it("a round in another cycle cannot be voted in", async () => {
    await inRollback(async (db) => {
      await round1(db);
      const { rows } = await db.query("insert into public.cycles (name, status) values ($1, 'closed') returning id", [`Old ${randomUUID().slice(0, 6)}`]);
      const { rows: ev } = await db.query("insert into public.events (cycle_id, round_number, name, voting_enabled, voting_state) values ($1, 1, 'Old', true, 'open') returning id", [rows[0].id]);
      await actAs(db, active.id);
      await refused(db, CAST, [ev[0].id, active.member.id, "[]", 0, randomUUID()], /No voting/);
    });
  });

  it("only admins open and close, once each, one round at a time, and both are logged", async () => {
    await inRollback(async (db) => {
      const r1 = await round1(db, "not_started");
      const r2 = (await db.query("select id from public.events where cycle_id = $1 and round_number = 2", [cycleId])).rows[0].id;
      const r4 = (await db.query("select id from public.events where cycle_id = $1 and round_number = 4", [cycleId])).rows[0].id;
      for (const who of [active, pending, a, stranger]) {
        await db.query("savepoint p");
        await actAs(db, who.id);
        for (const fn of ["open_voting", "close_voting"]) await refused(db, `select public.${fn}($1)`, [r1], /Admin access required/);
        await refused(db, "select public.set_vote_exception($1, $2, true)", [r1, absent.rushee.id], /Admin access required/);
        await db.query("rollback to savepoint p");
      }
      await actAs(db, admin.id);
      await refused(db, "select public.close_voting($1)", [r1], /not open/);
      await refused(db, "select public.open_voting($1)", [r4], /No voting/);
      await db.query("select public.open_voting($1)", [r1]);
      await db.query("select public.open_voting($1)", [r1]); // a second tap changes nothing
      await refused(db, "select public.open_voting($1)", [r2], /still open/);
      await db.query("select public.close_voting($1)", [r1]);
      await db.query("select public.close_voting($1)", [r1]);
      await refused(db, "select public.open_voting($1)", [r1], /has closed/);
      await db.query("select public.open_voting($1)", [r2]);
      const { rows: log } = await db.query("select action, target_id from public.audit_log where actor_user_id = $1 and action like 'voting.%'", [admin.id]);
      expect(log.filter((l) => l.target_id === r1).map((l) => l.action).sort()).toEqual(["voting.close", "voting.open"]);
      // Turning voting off would be a way around closing the round.
      await refused(db, "update public.events set voting_enabled = false where id = $1", [r2], /Voting has opened/);
    });
  });

  it("while open nobody sees a tally or another ballot, and undoing a check-in does not give one away", async () => {
    await inRollback(async (db) => {
      const e = await round1(db);
      await actAs(db, active.id);
      await cast(db, e, { [a.rushee.id]: 3 }, 0);
      const participation = async () => (await db.query("select voters from public.event_participation($1)", [e])).rows[0]?.voters;
      await asOwner(db);
      await actAs(db, admin.id);
      const before = await participation();
      expect((await db.query("select * from public.event_tallies($1)", [e])).rows).toEqual([]);
      expect((await db.query("select * from public.votes where event_id = $1", [e])).rows).toEqual([]);
      expect((await db.query("select * from public.vote_ballots where event_id = $1", [e])).rows).toEqual([]);
      await db.query("select public.undo_check_in($1, $2)", [e, a.rushee.id]);
      expect(await participation(), "a drop would show they had votes").toBe(before);
      await asOwner(db);
      await actAs(db, other.id);
      expect((await db.query("select * from public.event_tallies($1)", [e])).rows).toEqual([]);
      expect(await participation()).toBeUndefined();
      expect((await db.query("select * from public.vote_ballots where event_id = $1", [e])).rows).toEqual([]);
      // The voter finds out: their old ballot is stale, and the votes are free to use again.
      await asOwner(db);
      await actAs(db, active.id);
      expect(await cast(db, e, { [a.rushee.id]: 3 }, 1)).toMatchObject({ status: "stale", votes: {} });
      expect(await cast(db, e, { [b.rushee.id]: 3 }, 2)).toMatchObject({ status: "saved" });
    });
  });
});

describe("a real night: 50 actives at once", () => {
  let admin: Awaited<ReturnType<typeof createMember>>;
  let cycleId: string;
  let actives: Persona[];
  let rusheeIds: string[];
  let event: Record<number, string>;
  const svc = serviceClient();

  const cast = async (p: Persona, eventId: string, v: Record<string, number>, revision: number, saveId = randomUUID()) => {
    const { data, error } = await p.client.rpc("cast_votes", {
      p_event_id: eventId, p_voter: p.memberId!, p_votes: Object.entries(v).map(([rushee_id, count]) => ({ rushee_id, count })), p_revision: revision, p_save_id: saveId,
    });
    if (error) throw error;
    return data as { status: string; revision: number; votes: Record<string, number> };
  };
  const pick = (i: number, k: number) => rusheeIds[(i * 7 + k * 3) % rusheeIds.length];
  const stored = (eventId: string) =>
    runSql<{ voter: string; rushee: string; count: number }>("select voter_member_id as voter, rushee_id as rushee, count from public.votes where event_id = $1", [eventId]);

  beforeAll(async () => {
    admin = await createMember("admin", "approved");
    cycleId = await createTestCycle(admin, { stage: "registration", rushees: 30, actives: 50 });
    actives = await personas(cycleId, "active");
    expect(actives).toHaveLength(50);
    event = Object.fromEntries((await svc.from("events").select("id, round_number").eq("cycle_id", cycleId)).data!.map((e) => [e.round_number, e.id]));
    rusheeIds = (await svc.from("rushees").select("id").eq("cycle_id", cycleId).order("id")).data!.map((r) => r.id);
    for (const n of [1, 2]) {
      const { error } = await svc.from("check_ins").insert(rusheeIds.map((id) => ({ event_id: event[n], rushee_id: id, method: "manual" as const })));
      if (error) throw error;
    }
    expect((await admin.client.rpc("open_voting", { p_event_id: event[1] })).error).toBeNull();
  }, 180_000);

  afterAll(async () => {
    if (cycleId) await admin.client.rpc("delete_test_cycle", { p_cycle_id: cycleId });
  });

  it("everyone saves at the same moment, and every vote counts exactly once", async () => {
    const ballots = actives.map((_, i) => (i % 3 === 0 ? { [pick(i, 0)]: 3 } : { [pick(i, 0)]: 2, [pick(i, 1)]: 1 }));
    // Every phone sends its save twice at once, the way a retry on weak signal does.
    const replies = await Promise.all(actives.flatMap((p, i) => {
      const id = randomUUID();
      return [cast(p, event[1], ballots[i], 0, id), cast(p, event[1], ballots[i], 0, id)];
    }));
    expect(replies.map((r) => r.status)).toEqual(replies.map(() => "saved"));
    const rows = await stored(event[1]);
    expect(rows.reduce((n, r) => n + r.count, 0)).toBe(150);
    for (const [i, p] of actives.entries()) {
      expect(Object.fromEntries(rows.filter((r) => r.voter === p.memberId).map((r) => [r.rushee, r.count]))).toEqual(ballots[i]);
    }
    expect((await admin.client.rpc("event_participation", { p_event_id: event[1] })).data).toEqual([{ voters: 50, members: 50 }]);
    expect((await admin.client.rpc("event_tallies", { p_event_id: event[1] })).data).toEqual([]);
  });

  it("one active sending 20 different ballots at once still gets one budget", async () => {
    const p = actives[0];
    const replies = await Promise.all(Array.from({ length: 20 }, (_, k) => cast(p, event[1], { [rusheeIds[k]]: 3 }, 1)));
    expect(replies.filter((r) => r.status === "saved")).toHaveLength(1);
    expect(replies.filter((r) => r.status === "stale")).toHaveLength(19);
    expect((await stored(event[1])).filter((r) => r.voter === p.memberId).reduce((n, r) => n + r.count, 0)).toBe(3);
  });

  it("closing while votes arrive: whatever was confirmed counts, and nothing else does", async () => {
    const before = new Map<string, Record<string, number>>();
    for (const r of await stored(event[1])) before.set(r.voter, { ...before.get(r.voter), [r.rushee]: r.count });
    const revisions = new Map((await runSql<{ voter: string; revision: number }>("select voter_member_id as voter, revision from public.vote_ballots where event_id = $1", [event[1]])).map((r) => [r.voter, r.revision]));
    const next = actives.map((_, i) => ({ [pick(i, 2)]: 3 }));
    const send = (i: number) => cast(actives[i], event[1], next[i], revisions.get(actives[i].memberId!)!);
    const range = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => from + k);
    // The first 15 land, the close races the next 25, and the last 10 come after it.
    const first = await Promise.all(range(0, 15).map(send));
    const [racing, close] = await Promise.all([
      Promise.all(range(15, 40).map(send)),
      admin.client.rpc("close_voting", { p_event_id: event[1] }),
    ]);
    expect(close.error).toBeNull();
    const replies = [...first, ...racing, ...(await Promise.all(range(40, 50).map(send)))];
    expect(new Set(replies.map((r) => r.status)), "the close landed in the middle").toEqual(new Set(["saved", "closed"]));
    const rows = await stored(event[1]);
    for (const [i, p] of actives.entries()) {
      const mine = Object.fromEntries(rows.filter((r) => r.voter === p.memberId).map((r) => [r.rushee, r.count]));
      expect(mine).toEqual(replies[i].status === "saved" ? next[i] : before.get(p.memberId!));
    }
    // After close: totals for every active, and still only their own votes.
    const { data: totals } = await actives[1].client.rpc("event_tallies", { p_event_id: event[1] });
    expect(totals!.reduce((n, t) => n + t.total, 0)).toBe(150);
    const { data: visible } = await actives[1].client.from("votes").select("voter_member_id");
    expect(new Set(visible!.map((v) => v.voter_member_id))).toEqual(new Set([actives[1].memberId]));
  });

  it("on weak signal, what the phone shows as saved is what is stored", async () => {
    const { Ballot } = await import("@/lib/votes/ballot");
    expect((await admin.client.rpc("open_voting", { p_event_id: event[2] })).error).toBeNull();
    const p = actives[2];
    // A third of requests are lost on the way out, a third lose the reply after landing.
    let n = 0;
    const ballot = new Ballot({
      eventId: event[2], voter: p.memberId!, budget: 3, votes: {}, revision: 0,
      send: async (r) => {
        const fate = n++ % 3;
        if (fate === 0) throw new Error("lost request");
        const { data, error } = await p.client.rpc("cast_votes", { p_event_id: r.eventId, p_voter: r.voter, p_votes: r.votes, p_revision: r.revision, p_save_id: r.saveId });
        if (error) throw error;
        if (fate === 1) throw new Error("lost reply");
        const d = data as { status: "saved"; revision: number; save_id: string; votes: Record<string, number> };
        return { status: d.status, revision: d.revision, saveId: d.save_id, votes: d.votes };
      },
    });
    const settle = async () => {
      for (let i = 0; i < 200 && ballot.getState().phase !== "saved"; i++) {
        await new Promise((r) => setTimeout(r, 50));
        if (ballot.getState().phase === "offline") ballot.retry();
      }
      expect(ballot.getState().phase).toBe("saved");
      const mine = Object.fromEntries((await stored(event[2])).filter((r) => r.voter === p.memberId).map((r) => [r.rushee, r.count]));
      expect(mine).toEqual(ballot.getState().votes);
    };
    ballot.set(rusheeIds[0], 1);
    ballot.set(rusheeIds[0], 2);
    ballot.set(rusheeIds[1], 1);
    await settle();
    for (const [id, c] of [[rusheeIds[1], 0], [rusheeIds[2], 1], [rusheeIds[0], 1], [rusheeIds[0], 2]] as const) {
      ballot.set(id, c);
      await new Promise((r) => setTimeout(r, 450));
    }
    await settle();
    expect(ballot.getState().votes).toEqual({ [rusheeIds[0]]: 2, [rusheeIds[2]]: 1 });
  });
});

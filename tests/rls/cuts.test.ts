// Cuts and releases: the right ranking, ties settled by an admin, and nothing a rushee
// can reach changes until the release.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actAs, anonClient, createMember, createTestCycle, inRollback, personas, runSql, serviceClient, type Persona } from "../helpers";

const svc = serviceClient();
const asOwner = (db: pg.Client) => db.query("reset role");
async function refused(db: pg.Client, sql: string, params: unknown[], message: RegExp) {
  await db.query("savepoint s");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.query("rollback to savepoint s");
}

let admin: Awaited<ReturnType<typeof createMember>>;
let cycleId: string;
let actives: Persona[];
let rushees: Persona[];
let event: Record<number, string>;

beforeAll(async () => {
  admin = await createMember("admin", "approved");
  cycleId = await createTestCycle(admin, { stage: "registration", rushees: 12, actives: 6 });
  [actives, rushees] = [await personas(cycleId, "active"), await personas(cycleId, "rushee")];
  event = Object.fromEntries((await svc.from("events").select("id, round_number").eq("cycle_id", cycleId)).data!.map((e) => [e.round_number, e.id]));
}, 120_000);

afterAll(async () => {
  if (cycleId) await admin.client.rpc("delete_test_cycle", { p_cycle_id: cycleId });
});

const CUT = "select public.make_cut($1, $2, $3, $4) as revision";
const RELEASE = "select public.release_cut($1, $2) as id";
const ids = (from: number, to = from + 1) => rushees.slice(from, to).map((r) => r.rusheeId!);

// scores[i] votes for rushee i in this round, then the round is closed.
async function vote(db: pg.Client, round: number, scores: number[]) {
  await db.query("update public.events set voting_state = 'closed' where id = $1", [event[round]]);
  for (const [i, n] of scores.entries()) {
    if (n) await db.query("insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, $4)", [event[round], actives[0].memberId, rushees[i].rusheeId, n]);
  }
}
const states = async (db: pg.Client) => {
  const { rows } = await db.query(
    `select p.rushee_id, p.internal_status, p.current_round, p.cut_after_round, r.released_status, r.released_round, r.title
       from public.rushee_pipeline p join public.rushee_releases r using (rushee_id) join public.rushees x on x.id = p.rushee_id where x.cycle_id = $1`, [cycleId]);
  return new Map(rows.map((r) => [r.rushee_id, r]));
};

describe("making a cut", () => {
  it("is refused until the rounds it ranks on are closed", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      await refused(db, CUT, [1, ids(0, 6), [], 0], /Close voting for Meet the Chapter first/);
      await asOwner(db);
      await vote(db, 1, [3]);
      for (const state of ["not_started", "open"]) {
        await db.query("update public.events set voting_state = $2 where id = $1", [event[2], state]);
        await actAs(db, admin.id);
        await refused(db, CUT, [1, ids(0, 6), [], 0], /Close voting for Social Night first/);
        await refused(db, "select * from public.cut_board(1)", [], /Close voting for Social Night first/);
        expect((await db.query("select public.cut_status(1) as s")).rows[0].s).toBe("Close voting for Social Night first");
        await asOwner(db);
      }
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await db.query(CUT, [1, ids(0, 1), [], 0]);
      // Cut 2 waits for the Cut 1 release and for Round 3.
      await refused(db, CUT, [2, ids(0, 1), [], 0], /Release Cut 1 first/);
      await db.query(RELEASE, [1, 1]);
      await refused(db, CUT, [2, ids(0, 1), [], 0], /Close voting for Professional Night first/);
    });
  });

  it("Cut 1 ranks on Rounds 1 plus 2, Cut 2 on Round 3 with the earlier rounds shown", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [1, 3, 0]);
      await vote(db, 2, [4, 0, 1]);
      await db.query("insert into public.check_ins (event_id, rushee_id, method) values ($1, $2, 'manual')", [event[2], rushees[0].rusheeId]);
      const board = async (cut: number) => new Map((await db.query("select * from public.cut_board($1)", [cut])).rows.map((r) => [r.rushee_id, r]));
      await actAs(db, admin.id);
      const one = await board(1);
      expect(one.size).toBe(12);
      expect(one.get(rushees[0].rusheeId!)).toMatchObject({ score: 5, votes: { 1: 1, 2: 4 }, attended: [2] });
      expect(one.get(rushees[1].rusheeId!)).toMatchObject({ score: 3, votes: { 1: 3, 2: 0 }, attended: [] });
      await db.query(CUT, [1, ids(0, 3), [], 0]);
      await db.query(RELEASE, [1, 1]);
      await asOwner(db);
      await vote(db, 3, [0, 2, 6]);
      await actAs(db, admin.id);
      const two = await board(2);
      expect([...two.keys()].sort(), "only people still in").toEqual(ids(0, 3).sort());
      expect(two.get(rushees[2].rusheeId!)).toMatchObject({ score: 6, votes: { 1: 0, 2: 1, 3: 6 } });
      expect(two.get(rushees[0].rusheeId!).score).toBe(0);
    });
  });

  it("a tie at the cutoff is refused until an admin settles it by hand", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [9, 5, 5, 5, 1]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await refused(db, CUT, [1, ids(0, 2), [], 0], /Settle the tie/);
      // Adding one person by hand to a clean cutoff above the tie is a choice, not a tie broken by the app.
      await db.query("savepoint one");
      await db.query(CUT, [1, ids(0, 2), ids(1), 0]);
      await db.query("rollback to savepoint one");
      await refused(db, CUT, [1, ids(0, 3), ids(1), 0], /Settle the tie/);
      // Skipping someone with more votes without choosing them by hand is refused too.
      await refused(db, CUT, [1, [...ids(0), ...ids(4)], [], 0], /Settle the tie/);
      await db.query(CUT, [1, ids(0, 2), ids(1, 4), 0]);
      await asOwner(db);
      const s = await states(db);
      expect(rushees.slice(0, 5).map((r) => s.get(r.rusheeId!).internal_status)).toEqual(["active", "active", "cut", "cut", "cut"]);
      const { rows } = await db.query("select d.rushee_id from public.cut_decisions d join public.cuts c on c.id = d.cut_id where c.cycle_id = $1 and d.by_hand", [cycleId]);
      expect(rows.map((r) => r.rushee_id).sort()).toEqual(ids(1, 4).sort());
    });
  });

  it("can be changed until it is released, then never, and each step is logged", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [9, 8, 7, 6]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      expect((await db.query(CUT, [1, ids(0, 2), [], 0])).rows[0].revision).toBe(1);
      await refused(db, CUT, [1, ids(0, 3), [], 0], /Another admin changed/); // looking at an old page
      expect((await db.query(CUT, [1, ids(0, 4), [], 1])).rows[0].revision).toBe(2);
      await refused(db, RELEASE, [1, 1], /changed since you reviewed/);
      await asOwner(db);
      const s = await states(db);
      expect(rushees.slice(0, 5).map((r) => [s.get(r.rusheeId!).internal_status, s.get(r.rusheeId!).current_round, s.get(r.rusheeId!).cut_after_round])).toEqual([
        ["active", 3, null], ["active", 3, null], ["active", 3, null], ["active", 3, null], ["cut", 2, 2],
      ]);
      await actAs(db, admin.id);
      await db.query(RELEASE, [1, 2]);
      await refused(db, CUT, [1, ids(0, 2), [], 2], /has been released/);
      const { rows } = await db.query("select action, details from public.audit_log where actor_user_id = $1 and action like 'cut.%'", [admin.id]);
      expect(rows.map((r) => r.action).sort()).toEqual(["cut.change", "cut.make", "cut.release"]);
      const change = rows.find((r) => r.action === "cut.change")!.details;
      expect([change.moving_on, change.not_moving_on, change.advance.length, change.advance_before.length]).toEqual([4, 8, 4, 2]);
      expect(rows.find((r) => r.action === "cut.release")!.details).toMatchObject({ moving_on: 4, not_moving_on: 8, emails_queued: 12 });
    });
  });

  it("refuses strangers to the round, and a cut where nobody moves on", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [1]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await refused(db, CUT, [1, [randomUUID()], [], 0], /not in the round/);
      await refused(db, CUT, [1, [], [], 0], /At least one person/);
      await refused(db, CUT, [3, ids(0), [], 0], /No such cut/);
      await refused(db, RELEASE, [1, 1], /Make the cut first/);
    });
  });

  it("nobody but an admin can cut, release, or read any of it", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [5]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await db.query(CUT, [1, ids(0), [], 0]);
      await asOwner(db);
      for (const who of [actives[0], rushees[0]]) {
        await db.query("savepoint p");
        await actAs(db, who.id);
        for (const [sql, params] of [[CUT, [1, ids(0), [], 1]], [RELEASE, [1, 1]], ["select * from public.cut_board(1)", []], ["select public.cut_status(1)", []], ["select public.retry_release_emails($1)", [randomUUID()]]] as const) {
          await refused(db, sql, [...params], /Admin access required/);
        }
        for (const t of ["cuts", "cut_decisions", "email_log"]) {
          expect((await db.query(`select * from public.${t}`)).rowCount, t).toBe(0);
          await refused(db, `delete from public.${t}`, [], /permission denied/i);
        }
        for (const sql of ["select public.test_cycle_cut($1, 1, '{}', '{}')", "select public.test_cycle_release($1, 1, now())", "select * from public.test_cycle_scores($1, 1)", "select * from public.claim_release_emails($1, 5)"]) {
          await refused(db, sql, [cycleId], /permission denied/i);
        }
        await db.query("rollback to savepoint p");
      }
    });
  });

  it("the test cycle shortcuts refuse a real cycle", async () => {
    await inRollback(async (db) => {
      const { rows } = await db.query("insert into public.cycles (name, status) values ($1, 'draft') returning id", [`Real ${randomUUID().slice(0, 6)}`]);
      await refused(db, "select public.test_cycle_cut($1, 1, '{}', '{}')", [rows[0].id], /Not a test cycle/);
      await refused(db, "select public.test_cycle_release($1, 1, now())", [rows[0].id], /Not a test cycle/);
    });
  });
});

describe("releasing", () => {
  it("Cut 1 invites to Round 3, Cut 2 opens the application with Aftermath, and the rest keep their round", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [9, 8, 7]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await db.query(CUT, [1, ids(0, 3), [], 0]);
      await db.query(RELEASE, [1, 1]);
      await asOwner(db);
      let s = await states(db);
      const seen = (i: number) => [s.get(rushees[i].rusheeId!).released_status, s.get(rushees[i].rusheeId!).released_round];
      expect([seen(0), seen(2), seen(3)]).toEqual([["invited_next_round", 3], ["invited_next_round", 3], ["not_moving_forward", 2]]);
      await vote(db, 3, [5, 1]);
      await actAs(db, admin.id);
      await db.query(CUT, [2, ids(0, 1), [], 0]);
      await db.query(RELEASE, [2, 1]);
      await asOwner(db);
      s = await states(db);
      expect([seen(0), seen(1), seen(3)]).toEqual([["application_open", 4], ["not_moving_forward", 3], ["not_moving_forward", 2]]);
      expect(s.get(rushees[0].rusheeId!).title).toBe("You're moving on");
      // One email each per release. People cut at Cut 1 hear nothing about Cut 2.
      const { rows } = await db.query("select c.cut_number, count(*)::int as n from public.email_log l join public.cuts c on c.id = l.cut_id where l.cycle_id = $1 group by 1 order by 1", [cycleId]);
      expect(rows).toEqual([{ cut_number: 1, n: 12 }, { cut_number: 2, n: 3 }]);
    });
  });

  it("releasing twice changes nothing more", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [9]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await db.query(CUT, [1, ids(0), [], 0]);
      const first = (await db.query(RELEASE, [1, 1])).rows[0].id;
      expect((await db.query(RELEASE, [1, 1])).rows[0].id).toBe(first);
      expect((await db.query("select 1 from public.email_log where cut_id = $1", [first])).rowCount).toBe(12);
      expect((await db.query("select 1 from public.audit_log where target_id = $1 and action = 'cut.release'", [first])).rowCount).toBe(1);
    });
  });

  it("is refused if someone registered after the cut and was never decided on", async () => {
    await inRollback(async (db) => {
      await vote(db, 1, [9]);
      await vote(db, 2, []);
      await actAs(db, admin.id);
      await db.query(CUT, [1, ids(0), [], 0]);
      await asOwner(db);
      const { rows } = await db.query("insert into public.rushees (cycle_id, user_id, year, major) values ($1, $2, 'First year', 'Late') returning id", [cycleId, admin.id]);
      await db.query("insert into public.rushee_pipeline (rushee_id) values ($1)", [rows[0].id]);
      await actAs(db, admin.id);
      await refused(db, RELEASE, [1, 1], /joined after/);
    });
  });
});

// Everything a signed in person can read or call through the API, with every answer,
// refusals included.
type Fn = { name: string; args: { name: string; type: string }[] };
async function probe(p: Persona, fns: Fn[], tables: string[], eventIds: string[], others: string[]) {
  const out: Record<string, unknown> = {};
  const raw = p.client as unknown as ReturnType<typeof anonClient>;
  for (const t of tables) {
    const all = await raw.from(t as "rushees").select("*");
    out[`table ${t}`] = all.error ? all.error.message : all.data.map((r) => ({ ...r, updated_at: undefined })).map((r) => JSON.stringify(r)).sort();
  }
  // Joins and filters that try to reach internal status sideways.
  for (const q of ["id, rushee_pipeline(*)", "id, cut_decisions(*)", "id, rushee_releases(*)", "id, email_log(*)", "id, votes(*)"]) {
    const r = await raw.from("rushees").select(q);
    out[`join ${q}`] = r.error?.message ?? JSON.stringify(r.data);
  }
  for (const id of others) {
    for (const t of ["rushee_pipeline", "rushee_releases", "cut_decisions", "email_log"]) {
      const r = await raw.from(t as "rushee_pipeline").select("*", { count: "exact" }).eq("rushee_id", id);
      out[`${t} ${id}`] = [r.error?.message, r.count, r.error ? null : r.data.length];
    }
  }
  const own = p.rusheeId!;
  const value = (a: { name: string; type: string }, i: number): unknown => {
    if (a.name === "p_event_id") return eventIds[i % eventIds.length];
    if (a.name === "p_code") return "PROBE2";
    if (a.name === "p_photo_path") return null;
    if (a.type === "uuid") return own;
    if (a.type === "uuid[]") return [own];
    if (a.type === "text[]") return [`${cycleId}/${own}/registration-a.jpg`];
    if (a.type === "integer") return 1;
    if (a.type === "boolean") return true;
    if (a.type === "jsonb") return [];
    return "probe";
  };
  for (const fn of fns) {
    for (const i of fn.args.some((a) => a.name === "p_event_id") ? eventIds.keys() : [0]) {
      const args = Object.fromEntries(fn.args.map((a) => [a.name, value(a, i)]));
      const r = await (raw.rpc as unknown as (n: string, a: object) => Promise<{ data: unknown; error: { message: string; code: string } | null }>).call(raw, fn.name, args);
      out[`call ${fn.name} ${i}`] = r.error ? `${r.error.code} ${r.error.message}` : r.data;
    }
  }
  return out;
}

describe("a rushee probing the database around an unreleased cut", () => {
  it("every table and every function answers the same until the release", async () => {
    // A night that happened: committed, so the rushees can look through the real API.
    for (const n of [1, 2]) {
      await runSql("update public.events set voting_state = 'closed' where id = $1", [event[n]]);
      for (const [i, r] of rushees.slice(0, 6).entries()) {
        await runSql("insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, $4)", [event[n], actives[i].memberId, r.rusheeId, 6 - i]);
      }
    }
    // Round 3 check-in is open, so a refused check-in is part of the probe.
    await runSql("update public.events set checkin_open = true, checkin_code = 'PROBE2' where id = $1", [event[3]]);

    const tables = (await svc.rpc("rls_report")).data!.map((t) => t.table_name);
    expect(tables).toEqual(expect.arrayContaining(["cuts", "cut_decisions", "email_log", "vote_ballots"]));
    const fns = (
      await runSql<{ name: string; args: { name: string; type: string }[] }>(`
        select p.proname as name,
          coalesce((select json_agg(json_build_object('name', p.proargnames[i], 'type', format_type(p.proargtypes[i - 1], null)) order by i)
                      from generate_series(1, p.pronargs) i), '[]') as args
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
        order by 1`)
    ).filter((f) => f.name !== "update_my_rushee_profile"); // would really change their profile
    expect(fns.map((f) => f.name)).toEqual(expect.arrayContaining(["make_cut", "release_cut", "cut_board", "check_in", "cast_votes", "event_tallies"]));

    const stays = rushees[0];
    const goes = rushees[8];
    const others = [stays.rusheeId!, goes.rusheeId!, rushees[4].rusheeId!];
    const look = () => Promise.all([stays, goes].map((p) => probe(p, fns, tables, [event[1], event[2], event[3]], others)));

    const before = await look();
    expect(before[0]["call check_in 0"]).toMatch(/Not on the list for this event/);
    expect(before[0]["call make_cut 0"]).toMatch(/Admin access required/);

    const advance = rushees.slice(0, 5).map((r) => r.rusheeId!);
    expect((await admin.client.rpc("make_cut", { p_cut: 1, p_advance: advance, p_by_hand: [], p_revision: 0 })).error).toBeNull();
    expect(await look(), "after the cut").toEqual(before);
    expect((await admin.client.rpc("make_cut", { p_cut: 1, p_advance: advance.slice(0, 3), p_by_hand: [], p_revision: 1 })).error).toBeNull();
    expect(await look(), "after changing it").toEqual(before);

    // Two admins press release at the same moment.
    const both = await Promise.all([1, 2].map(() => admin.client.rpc("release_cut", { p_cut: 1, p_revision: 2 })));
    expect(both.map((r) => r.error)).toEqual([null, null]);
    expect(both[0].data).toBe(both[1].data);
    expect(await runSql("select 1 from public.email_log where cut_id = $1", [both[0].data])).toHaveLength(12);

    const after = await look();
    // Their own release is the only thing that changed, for both of them.
    const changed = (i: number) => Object.keys(after[i]).filter((k) => JSON.stringify(after[i][k]) !== JSON.stringify(before[i][k]));
    const ownRelease = ["join id, rushee_releases(*)", "table rushee_releases"];
    expect(changed(1).sort()).toEqual(ownRelease);
    // The one moving on can now pass the list, and is asked for the selfie.
    expect(changed(0).sort()).toEqual(["call check_in 0", ...ownRelease].sort());
    expect(after[0]["call check_in 0"]).toMatch(/Selfie required/);
    expect(after[1]["call check_in 0"]).toBe(before[1]["call check_in 0"]);
  }, 120_000);
});

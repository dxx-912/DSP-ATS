// Step 1 fixes from docs/flow-audit.md: photo links, past cycles, the Round 3 edit
// lock, and the log and locks on events.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { SIGNED_URL_SECONDS, signPhotos } from "@/lib/data/photos";
import {
  TINY_JPEG,
  actAs,
  anonClient,
  createMember,
  createRushee,
  createUser,
  inRollback,
  openActiveCycle,
  serviceClient,
  type Client,
} from "../helpers";

type Rushee = Awaited<ReturnType<typeof createRushee>>;
type MemberUser = Awaited<ReturnType<typeof createMember>>;

const ONE_YEAR = 365 * 24 * 60 * 60;

let cycleId: string;
let admin: MemberUser;
let rushee: Rushee;

beforeAll(async () => {
  cycleId = (await openActiveCycle()).id;
  admin = await createMember("admin", "approved");
  rushee = await createRushee();
});

// signPhotos takes the app's server client. A signed in test client behaves the same.
const sign = (client: Client, paths: string[]) => signPhotos(client as unknown as Parameters<typeof signPhotos>[0], paths);

describe("photo links", () => {
  let path: string;
  let roles: Record<string, Client>;

  beforeAll(async () => {
    path = `${cycleId}/${rushee.rushee.id}/registration-${randomUUID().slice(0, 8)}.jpg`;
    const svc = serviceClient();
    const { error } = await svc.storage.from("photos").upload(path, TINY_JPEG, { contentType: "image/jpeg" });
    if (error) throw error;
    const nib = await createMember("active", "approved");
    await svc.from("members").update({ is_new_initiate: true }).eq("id", nib.member.id);
    roles = {
      "signed out": anonClient(),
      "no role": (await createUser()).client,
      "the rushee in the photo": rushee.client,
      "another rushee": (await createRushee()).client,
      "pending active": (await createMember("active", "pending")).client,
      "revoked active": (await createMember("active", "revoked")).client,
      "approved active": (await createMember("active", "approved")).client,
      "new initiate": nib.client,
      admin: admin.client,
    };
  });

  it("nobody can make a 1 year link, or reach the bucket any other way", async () => {
    // The same calls do work with the server's key, so a refusal below means something.
    const control = await serviceClient().storage.from("photos").createSignedUrl(path, ONE_YEAR);
    expect((await fetch(control.data!.signedUrl)).status).toBe(200);

    for (const [role, client] of Object.entries(roles)) {
      const bucket = client.storage.from("photos");
      const one = await bucket.createSignedUrl(path, ONE_YEAR);
      expect(one.error, `${role}: 1 year link`).not.toBeNull();
      expect(one.data?.signedUrl, `${role}: 1 year link`).toBeFalsy();
      expect((await bucket.createSignedUrl(path, 60)).data?.signedUrl, `${role}: 1 minute link`).toBeFalsy();
      const many = await bucket.createSignedUrls([path], ONE_YEAR);
      expect((many.data ?? []).filter((r) => r.signedUrl), `${role}: batch links`).toEqual([]);
      expect((await bucket.download(path)).error, `${role}: download`).not.toBeNull();
      expect((await bucket.list(`${cycleId}/${rushee.rushee.id}`)).data ?? [], `${role}: list`).toEqual([]);
      const uploadLink = await bucket.createSignedUploadUrl(path.replace(".jpg", "-x.jpg"));
      expect(uploadLink.data?.signedUrl, `${role}: upload link`).toBeFalsy();
      const copy = await bucket.copy(path, path.replace(".jpg", "-copy.jpg"));
      expect(copy.error, `${role}: copy`).not.toBeNull();
      const publicUrl = bucket.getPublicUrl(path).data.publicUrl;
      expect((await fetch(publicUrl)).status, `${role}: public address`).not.toBe(200);
    }
  });

  it("nobody can upload, replace or delete a photo directly", async () => {
    for (const [role, client] of Object.entries(roles)) {
      const bucket = client.storage.from("photos");
      const fresh = `${cycleId}/${rushee.rushee.id}/registration-${randomUUID().slice(0, 8)}.jpg`;
      const opts = { contentType: "image/jpeg" };
      expect((await bucket.upload(fresh, TINY_JPEG, opts)).error, `${role}: upload`).not.toBeNull();
      expect((await bucket.upload(path, TINY_JPEG, { ...opts, upsert: true })).error, `${role}: replace`).not.toBeNull();
      await bucket.remove([path]);
    }
    expect((await serviceClient().storage.from("photos").download(path)).error).toBeNull();
  });

  it("our server makes links that last minutes, only for roles that may see the photo", async () => {
    const may = ["the rushee in the photo", "approved active", "new initiate", "admin"];
    for (const [role, client] of Object.entries(roles)) {
      const url = (await sign(client, [path])).get(path);
      if (!may.includes(role)) {
        expect(url, role).toBeUndefined();
        continue;
      }
      expect((await fetch(url!)).status, role).toBe(200);
      const token = new URL(url!).searchParams.get("token")!;
      const { iat, exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
      expect(exp - iat, role).toBe(SIGNED_URL_SECONDS);
      expect(exp - iat, role).toBeLessThanOrEqual(600);
    }
  });

  it("the role check only passes well formed paths", async () => {
    const odd = [`${cycleId}/../x.jpg`, `${cycleId}/${rushee.rushee.id}/../../x.jpg`, `${cycleId}/`, "", "x"];
    expect((await admin.client.rpc("readable_photos", { p_paths: odd })).data).toEqual([]);
    expect((await anonClient().rpc("readable_photos", { p_paths: [path] })).error).not.toBeNull();
  });
});

describe("past cycles", () => {
  // Four closed cycles, newest first, each with an event, a rushee, a check-in and a closed vote.
  async function closedCycles(db: pg.Client) {
    const out: { id: string; event: string; rushee: string; user: string; photo: string }[] = [];
    for (let i = 1; i <= 4; i++) {
      const user = await createUser();
      const { rows: c } = await db.query(
        "insert into public.cycles (name, status, activated_at) values ($1, 'closed', now() + interval '1 hour' - make_interval(mins => $2)) returning id",
        [`Old ${randomUUID().slice(0, 6)}`, i],
      );
      const { rows: e } = await db.query(
        "insert into public.events (cycle_id, round_number, name, voting_state) values ($1, 1, 'Old', 'closed') returning id",
        [c[0].id],
      );
      const { rows: r } = await db.query(
        "insert into public.rushees (cycle_id, user_id, year, major) values ($1, $2, 'First year', 'Math') returning id",
        [c[0].id, user.id],
      );
      await db.query("insert into public.rushee_pipeline (rushee_id) values ($1)", [r[0].id]);
      await db.query("insert into public.rushee_releases (rushee_id, title, message) values ($1, 't', 'm')", [r[0].id]);
      await db.query("insert into public.check_ins (event_id, rushee_id, method) values ($1, $2, 'manual')", [e[0].id, r[0].id]);
      await db.query("insert into public.votes (event_id, voter_member_id, rushee_id, count) values ($1, $2, $3, 1)", [e[0].id, admin.member.id, r[0].id]);
      await db.query("insert into public.status_templates (cycle_id, status, title, body) values ($1, 'registered', 't', 'b')", [c[0].id]);
      out.push({ id: c[0].id, event: e[0].id, rushee: r[0].id, user: user.id, photo: `${c[0].id}/${r[0].id}/registration-a.jpg` });
    }
    return out;
  }

  const CHECKS: [string, string, (c: { id: string; event: string; rushee: string; user: string; photo: string }) => unknown][] = [
    ["cycle", "select 1 from public.cycles where id = $1", (c) => c.id],
    ["events", "select 1 from public.events where id = $1", (c) => c.event],
    ["rushee", "select 1 from public.rushees where id = $1", (c) => c.rushee],
    ["profile", "select 1 from public.profiles where user_id = $1", (c) => c.user],
    ["pipeline", "select 1 from public.rushee_pipeline where rushee_id = $1", (c) => c.rushee],
    ["release", "select 1 from public.rushee_releases where rushee_id = $1", (c) => c.rushee],
    ["check-in", "select 1 from public.check_ins where rushee_id = $1", (c) => c.rushee],
    ["messages", "select 1 from public.status_templates where cycle_id = $1", (c) => c.id],
    ["vote totals", "select 1 from public.event_tallies($1)", (c) => c.event],
    ["participation", "select 1 from public.event_participation($1)", (c) => c.event],
    ["photo", "select 1 from public.readable_photos(array[$1]::text[])", (c) => c.photo],
  ];

  it("an admin reads the current cycle and the two before it, and nothing older", async () => {
    await inRollback(async (db) => {
      const old = await closedCycles(db);
      await actAs(db, admin.id);
      expect((await db.query("select 1 from public.cycles where id = $1", [cycleId])).rowCount).toBe(1);
      for (const [what, sql, arg] of CHECKS) {
        const seen = [];
        for (const c of old) seen.push((await db.query(sql, [arg(c)])).rowCount! > 0);
        expect(seen, what).toEqual([true, true, false, false]);
      }
    });
  });

  it("an admin cannot change a cycle or person they can no longer read", async () => {
    await inRollback(async (db) => {
      const old = await closedCycles(db);
      await actAs(db, admin.id);
      const last = old[3];
      expect((await db.query("update public.events set location = 'x' where id = $1", [last.event])).rowCount).toBe(0);
      expect((await db.query("delete from public.events where id = $1", [last.event])).rowCount).toBe(0);
      expect((await db.query("update public.status_templates set body = 'x' where cycle_id = $1", [last.id])).rowCount).toBe(0);
      expect((await db.query("update public.profiles set phone = 'x' where user_id = $1", [last.user])).rowCount).toBe(0);
    });
  });

  it("someone from an old cycle who rushes again is readable again", async () => {
    await inRollback(async (db) => {
      const old = await closedCycles(db);
      await db.query("insert into public.rushees (cycle_id, user_id, year, major) values ($1, $2, 'Second year', 'Math')", [cycleId, old[3].user]);
      await actAs(db, admin.id);
      expect((await db.query("select 1 from public.profiles where user_id = $1", [old[3].user])).rowCount).toBe(1);
      expect((await db.query("select cycle_id from public.rushees where user_id = $1", [old[3].user])).rows).toEqual([{ cycle_id: cycleId }]);
    });
  });

  it("an active reads no past cycle at all", async () => {
    const active = await createMember("active", "approved");
    await inRollback(async (db) => {
      const old = await closedCycles(db);
      await actAs(db, active.id);
      for (const [what, sql, arg] of CHECKS) {
        for (const c of old) expect((await db.query(sql, [arg(c)])).rowCount, what).toBe(0);
      }
    });
  });
});

describe("Round 3 edit lock", () => {
  const startRound3 = (db: pg.Client) =>
    db.query("update public.events set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where cycle_id = $1 and round_number = 3", [cycleId]);

  it("before Round 3 a rushee can edit their profile directly", async () => {
    expect((await rushee.client.from("profiles").update({ phone: "(310) 555-0199" }).eq("user_id", rushee.id)).error).toBeNull();
  });

  it("after Round 3 starts, every field is refused, directly and through the function", async () => {
    await inRollback(async (db) => {
      await startRound3(db);
      await actAs(db, rushee.id);
      const attempts = [
        ...["full_name", "preferred_name", "pronouns", "phone"].map((f) => `update public.profiles set ${f} = 'Changed'`),
        "select public.update_my_rushee_profile('A', null, null, '1', 'First year', 'Math')",
      ];
      for (const sql of attempts) {
        await db.query("savepoint s");
        await expect(db.query(sql), sql).rejects.toThrow(/closed/);
        await db.query("rollback to savepoint s");
      }
      const { rows } = await db.query("select full_name from public.profiles where user_id = $1", [rushee.id]);
      expect(rows[0].full_name).not.toBe("Changed");
    });
  });

  it("the lock stays on after the cycle closes", async () => {
    await inRollback(async (db) => {
      await startRound3(db);
      await db.query("update public.cycles set status = 'closed', registration_open = false where id = $1", [cycleId]);
      await actAs(db, rushee.id);
      await expect(db.query("update public.profiles set phone = 'x'")).rejects.toThrow(/closed/);
    });
  });

  it("admins can still fix a rushee's details, and members can edit their own", async () => {
    const active = await createMember("active", "approved");
    await inRollback(async (db) => {
      await startRound3(db);
      await db.query("savepoint s");
      await actAs(db, admin.id);
      expect((await db.query("update public.profiles set phone = 'fixed' where user_id = $1", [rushee.id])).rowCount).toBe(1);
      await db.query("rollback to savepoint s");
      await actAs(db, active.id);
      expect((await db.query("update public.profiles set phone = 'mine' where user_id = $1", [active.id])).rowCount).toBe(1);
    });
  });

  it("registering again in a later cycle is not blocked by the old lock", async () => {
    await inRollback(async (db) => {
      await startRound3(db);
      await db.query("update public.cycles set status = 'closed', registration_open = false where id = $1", [cycleId]);
      const { rows } = await db.query("insert into public.cycles (name, status, registration_open) values ($1, 'active', true) returning id", [`Next ${randomUUID().slice(0, 6)}`]);
      await actAs(db, rushee.id);
      await db.query("select public.register_rushee('New Name', null, null, '1', 'Second year', 'Math')");
      const { rows: mine } = await db.query("select full_name from public.profiles where user_id = $1", [rushee.id]);
      expect(mine[0].full_name).toBe("New Name");
      expect((await db.query("select 1 from public.rushees where cycle_id = $1", [rows[0].id])).rowCount).toBe(1);
    });
  });
});

describe("event changes", () => {
  const round = async (db: pg.Client, n: number) =>
    (await db.query("select id from public.events where cycle_id = $1 and round_number = $2", [cycleId, n])).rows[0].id as string;
  const log = async (db: pg.Client, action: string, id: string) => {
    await db.query("reset role");
    return (await db.query("select actor_user_id, details from public.audit_log where action = $1 and target_id = $2", [action, id])).rows;
  };

  it("an edit is logged with who, the old value and the new one", async () => {
    await inRollback(async (db) => {
      const id = await round(db, 4);
      await db.query("update public.events set location = 'Before' where id = $1", [id]);
      await actAs(db, admin.id);
      await db.query("update public.events set location = 'Royce Hall', vote_budget = 5 where id = $1", [id]);
      const rows = (await log(db, "event.update", id)).filter((r) => r.actor_user_id === admin.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].details.location).toEqual({ from: "Before", to: "Royce Hall" });
      expect(rows[0].details.vote_budget.to).toBe(5);
    });
  });

  it("saving with no changes logs nothing", async () => {
    await inRollback(async (db) => {
      const id = await round(db, 4);
      await actAs(db, admin.id);
      await db.query("update public.events set location = location where id = $1", [id]);
      expect((await log(db, "event.update", id)).filter((r) => r.actor_user_id === admin.id)).toEqual([]);
    });
  });

  it("a deletion is logged", async () => {
    await inRollback(async (db) => {
      const id = await round(db, 4);
      await db.query("delete from public.check_ins where event_id = $1", [id]); // other suites leave some in the shared cycle
      await actAs(db, admin.id);
      expect((await db.query("delete from public.events where id = $1", [id])).rowCount).toBe(1);
      const rows = await log(db, "event.delete", id);
      expect(rows).toMatchObject([{ actor_user_id: admin.id, details: { round_number: 4 } }]);
    });
  });

  it("once voting has opened, the budget is fixed and the round cannot be deleted", async () => {
    for (const state of ["open", "closed"]) {
      await inRollback(async (db) => {
        const id = await round(db, 2);
        await db.query("update public.events set voting_state = $2 where id = $1", [id, state]);
        await actAs(db, admin.id);
        for (const sql of ["update public.events set vote_budget = vote_budget + 1 where id = $1", "delete from public.events where id = $1"]) {
          await db.query("savepoint s");
          await expect(db.query(sql, [id]), `${state}: ${sql}`).rejects.toThrow(/Voting has opened/);
          await db.query("rollback to savepoint s");
        }
        // Other details can still be corrected.
        expect((await db.query("update public.events set location = 'Moved' where id = $1", [id])).rowCount).toBe(1);
      });
    }
  });

  it("before voting opens, both are allowed", async () => {
    await inRollback(async (db) => {
      const id = await round(db, 4);
      await db.query("delete from public.check_ins where event_id = $1", [id]); // other suites leave some in the shared cycle
      await actAs(db, admin.id);
      expect((await db.query("update public.events set vote_budget = 4 where id = $1", [id])).rowCount).toBe(1);
      expect((await db.query("delete from public.events where id = $1", [id])).rowCount).toBe(1);
    });
  });

  it("deleting a whole test cycle still works after voting", async () => {
    await inRollback(async (db) => {
      const { rows } = await db.query("insert into public.cycles (name, status, is_test, test_config) values ($1, 'active', true, '{}') returning id", [`T ${randomUUID().slice(0, 6)}`]);
      await db.query("insert into public.events (cycle_id, round_number, name, voting_state) values ($1, 1, 'R1', 'closed')", [rows[0].id]);
      await db.query("delete from public.cycles where id = $1", [rows[0].id]);
      expect((await db.query("select 1 from public.events where cycle_id = $1", [rows[0].id])).rowCount).toBe(0);
    });
  });
});

describe("activation needs a Round 3 start time", () => {
  it("is refused without one, and leaves the cycle a draft", async () => {
    await inRollback(async (db) => {
      await actAs(db, admin.id);
      const { rows } = await db.query("select * from public.create_cycle('No time yet')");
      await db.query("select public.close_cycle($1)", [cycleId]);
      await db.query("savepoint s");
      await expect(db.query("select public.activate_cycle($1)", [rows[0].id])).rejects.toThrow(/Round 3 needs a start time/);
      await db.query("rollback to savepoint s");
      expect((await db.query("select status from public.cycles where id = $1", [rows[0].id])).rows[0].status).toBe("draft");
      await db.query("update public.events set starts_at = now() + interval '3 days' where cycle_id = $1 and round_number = 3", [rows[0].id]);
      await db.query("select public.activate_cycle($1)", [rows[0].id]);
      expect((await db.query("select status from public.cycles where id = $1", [rows[0].id])).rows[0].status).toBe("active");
    });
  });

  it("an active cycle cannot lose it", async () => {
    await inRollback(async (db) => {
      await db.query("update public.events set voting_state = 'not_started' where cycle_id = $1 and round_number = 3", [cycleId]);
      await actAs(db, admin.id);
      for (const sql of [
        "update public.events set starts_at = null, ends_at = null where cycle_id = $1 and round_number = 3",
        "delete from public.events where cycle_id = $1 and round_number = 3",
      ]) {
        await db.query("savepoint s");
        await expect(db.query(sql, [cycleId])).rejects.toThrow(/Round 3 needs a start time/);
        await db.query("rollback to savepoint s");
      }
    });
  });
});

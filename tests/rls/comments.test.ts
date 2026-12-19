// Comments: who can write, edit and delete them, the event tag, and that no rushee or
// pending member can read one by any route.
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, anonClient, createMember, createRushee, createUser, inRollback, openActiveCycle, runSql, serviceClient, visibleRows } from "../helpers";

type Rushee = Awaited<ReturnType<typeof createRushee>>;
type Member = Awaited<ReturnType<typeof createMember>>;

describe("comments", () => {
  let cycleId: string;
  let subject: Rushee;
  let otherRushee: Rushee;
  let author: Member;
  let reader: Member;
  let admin: Member;
  let pending: Member;
  let revoked: Member;
  let commentId: string;
  const body = `Asked good questions about the consulting committee ${Date.now()}`;

  beforeAll(async () => {
    cycleId = (await openActiveCycle()).id;
    [subject, otherRushee, author, reader, admin, pending, revoked] = await Promise.all([
      createRushee(), createRushee(),
      createMember("active", "approved"), createMember("active", "approved"), createMember("admin", "approved"),
      createMember("active", "pending"), createMember("active", "revoked"),
    ]);
    const { data, error } = await author.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: `  ${body}  ` });
    expect(error).toBeNull();
    commentId = data!;
  });

  it("an active comments on a rushee and every active sees it with the author's name, newest first", async () => {
    const { data: second } = await reader.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "Second note" });
    const { data, error } = await reader.client.rpc("rushee_comments", { p_rushee_id: subject.rushee.id });
    expect(error).toBeNull();
    const ours = data!.filter((c) => c.id === commentId || c.id === second);
    expect(ours.map((c) => c.id)).toEqual([second, commentId]);
    const first = ours.find((c) => c.id === commentId)!;
    expect(first.body).toBe(body);
    expect(first.mine).toBe(false);
    const { data: profile } = await serviceClient().from("profiles").select("full_name").eq("user_id", author.id).single();
    expect(first.author_name).toBe(profile!.full_name ?? "An active");
    expect((await author.client.rpc("rushee_comments", { p_rushee_id: subject.rushee.id })).data!.find((c) => c.id === commentId)!.mine).toBe(true);
    expect((await admin.client.from("comments").select("id").eq("id", commentId)).data).toHaveLength(1);
    const counts = (await reader.client.rpc("comment_counts")).data!;
    expect(counts.find((c) => c.rushee_id === subject.rushee.id)!.comments).toBeGreaterThanOrEqual(2);
  });

  it("no rushee can read a comment, by table, function or count, and cannot write one", async () => {
    for (const r of [subject, otherRushee]) {
      expect(await visibleRows(r.client, "comments")).toEqual([]);
      expect((await r.client.rpc("rushee_comments", { p_rushee_id: subject.rushee.id })).data ?? []).toEqual([]);
      expect((await r.client.rpc("comment_counts")).data ?? []).toEqual([]);
      const add = await r.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "Hi" });
      expect(add.error?.message).toMatch(/approved actives only/i);
      expect((await r.client.rpc("delete_comment", { p_comment_id: commentId })).error).not.toBeNull();
      expect((await r.client.rpc("edit_comment", { p_comment_id: commentId, p_body: "x" })).error).not.toBeNull();
    }
  });

  it("pending and revoked members, people with no role and anon see nothing and cannot write", async () => {
    const nobody = await createUser();
    for (const c of [pending.client, revoked.client, nobody.client, anonClient()]) {
      expect(await visibleRows(c, "comments")).toEqual([]);
      expect((await c.rpc("rushee_comments", { p_rushee_id: subject.rushee.id })).data ?? []).toEqual([]);
      expect((await c.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "Hi" })).error).not.toBeNull();
    }
  });

  it("nobody but the service role can write the table directly", async () => {
    const insert = await author.client.from("comments").insert({ rushee_id: subject.rushee.id, author_member_id: author.member.id, body: "direct" });
    expect(insert.error).not.toBeNull();
    const update = await author.client.from("comments").update({ body: "changed" }).eq("id", commentId).select();
    expect(update.error !== null || update.data?.length === 0).toBe(true);
    const del = await admin.client.from("comments").delete().eq("id", commentId).select();
    expect(del.error !== null || del.data?.length === 0).toBe(true);
  });

  it("the author edits their own, nobody else can", async () => {
    expect((await reader.client.rpc("edit_comment", { p_comment_id: commentId, p_body: "Not mine" })).error?.message).toMatch(/not found/i);
    expect((await admin.client.rpc("edit_comment", { p_comment_id: commentId, p_body: "Not mine either" })).error?.message).toMatch(/not found/i);
    expect((await author.client.rpc("edit_comment", { p_comment_id: commentId, p_body: `${body}, edited` })).error).toBeNull();
    const row = (await reader.client.rpc("rushee_comments", { p_rushee_id: subject.rushee.id })).data!.find((c) => c.id === commentId)!;
    expect(row.body).toBe(`${body}, edited`);
    expect(row.edited_at).not.toBeNull();
  });

  it("an empty or very long comment is refused", async () => {
    expect((await author.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "   " })).error?.message).toMatch(/write something/i);
    expect((await author.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "x".repeat(1001) })).error?.message).toMatch(/1000/);
  });

  it("an active deletes their own, cannot delete someone else's, and an admin can delete any, logged", async () => {
    const { data: mine } = await reader.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "Delete me" });
    expect((await author.client.rpc("delete_comment", { p_comment_id: mine! })).error?.message).toMatch(/not found/i);
    expect((await reader.client.rpc("delete_comment", { p_comment_id: mine! })).error).toBeNull();
    expect((await author.client.from("comments").select("id").eq("id", mine!)).data).toEqual([]);

    const { data: theirs } = await reader.client.rpc("add_comment", { p_rushee_id: subject.rushee.id, p_body: "An admin removes this" });
    expect((await admin.client.rpc("delete_comment", { p_comment_id: theirs! })).error).toBeNull();
    expect((await reader.client.rpc("rushee_comments", { p_rushee_id: subject.rushee.id })).data!.some((c) => c.id === theirs)).toBe(false);
    const log = await runSql("select action from public.audit_log where target_id = $1", [theirs]);
    expect(log.map((r) => r.action)).toEqual(["comment.delete"]);
    // The row is kept, hidden.
    expect((await runSql("select deleted_at from public.comments where id = $1", [theirs]))[0].deleted_at).not.toBeNull();
  });

  it("a comment made while an event is on is tagged to it, and not otherwise", async () => {
    await inRollback(async (db) => {
      const { rows } = await db.query("select id from public.events where cycle_id = $1 order by round_number", [cycleId]);
      await db.query("update public.events set checkin_open = false where cycle_id = $1", [cycleId]);
      await db.query(
        "update public.events set starts_at = now() + interval '30 days', ends_at = now() + interval '30 days 2 hours' where cycle_id = $1",
        [cycleId],
      );
      await actAs(db, author.id);
      const off = (await db.query("select public.add_comment($1, 'Before rush') as id", [subject.rushee.id])).rows[0].id;
      await db.query("reset role");
      await db.query("update public.events set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where id = $1", [rows[1].id]);
      await actAs(db, author.id);
      const on = (await db.query("select public.add_comment($1, 'During Round 2') as id", [subject.rushee.id])).rows[0].id;
      await db.query("reset role");
      const tags = await db.query("select id, event_id from public.comments where id = any($1)", [[off, on]]);
      expect(tags.rows.find((r) => r.id === off).event_id).toBeNull();
      expect(tags.rows.find((r) => r.id === on).event_id).toBe(rows[1].id);
    });
  });

  it("an active cannot read or write comments on a rushee outside the active cycle", async () => {
    await inRollback(async (db) => {
      const { rows: [old] } = await db.query("insert into public.cycles (name, status) values ($1, 'closed') returning id", [`Old ${Date.now()}`]);
      const { rows: [r] } = await db.query("insert into public.rushees (cycle_id, user_id, year, major) values ($1, $2, 'First year', 'Economics') returning id", [old.id, otherRushee.id]);
      await db.query("insert into public.comments (rushee_id, author_member_id, body) values ($1, $2, 'Old note')", [r.id, author.member.id]);
      await actAs(db, reader.id);
      expect((await db.query("select count(*)::int as n from public.comments where rushee_id = $1", [r.id])).rows[0].n).toBe(0);
      await db.query("savepoint s");
      await expect(db.query("select public.add_comment($1, 'Hi')", [r.id])).rejects.toThrow(/not found/i);
      await db.query("rollback to savepoint s");
    });
  });
});

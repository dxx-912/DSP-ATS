// Applications: who can apply and when, who can read what, and that no active or other
// rushee reaches a transcript by table, function or storage path.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { attachFile, uploadLink } from "@/lib/data/application-files";
import { fakePdf } from "@/lib/fake-pdf";
import { actAs, anonClient, createMember, createTestCycle, createUser, inRollback, personas, runSql, serviceClient, visibleRows, type Client, type Persona } from "../helpers";

const svc = serviceClient();
let admin: Awaited<ReturnType<typeof createMember>>;
let cycleId: string;
let active: Persona;
let pending: Persona;
let me: Persona; // moving on, has not applied
let done: Persona; // moving on, submitted
let cut: Persona; // cut at Cut 2, released
let questions: string[];
let resume: { id: string; storage_path: string };
let transcript: { id: string; storage_path: string };

const full = () => Object.fromEntries(questions.map((q, i) => [q, `Answer ${i + 1}`]));
const SAVE = "select public.save_application($1, $2)";
const SUBMIT = "select public.submit_application($1, $2)";
const asOwner = (db: pg.Client) => db.query("reset role");
async function refused(db: pg.Client, sql: string, params: unknown[], message: RegExp) {
  await db.query("savepoint s");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.query("rollback to savepoint s");
}
async function addFiles(db: pg.Client, rusheeId: string, kinds = ["resume", "transcript"]) {
  for (const kind of kinds) {
    await db.query(
      `insert into public.application_files (application_id, kind, storage_path, file_name, size_bytes)
       select id, $2, $3, 'f.pdf', 10 from public.applications where rushee_id = $1`, [rusheeId, kind, `x/${rusheeId}/${kind}`]);
  }
}
const setNow = (db: pg.Client, iso: string) =>
  db.query("update public.cycles set test_config = jsonb_set(test_config, '{now}', to_jsonb($2::text)) where id = $1", [cycleId, iso]);

beforeAll(async () => {
  admin = await createMember("admin", "approved");
  cycleId = await createTestCycle(admin, { stage: "aftermath", rushees: 40, actives: 6 });
  const rushees = await personas(cycleId, "rushee");
  [active] = await personas(cycleId, "active");
  [pending] = await personas(cycleId, "pending");
  const by = (key: string) => rushees.find((r) => r.key === key)!;
  [me, done, cut] = [by("rushee-typical"), by("rushee-strong"), by("rushee-cut2")];
  questions = (await svc.from("application_questions").select("id").eq("cycle_id", cycleId).order("sort_order")).data!.map((q) => q.id);
  const { data } = await svc.from("application_files").select("id, kind, storage_path, applications!inner(rushee_id)").eq("applications.rushee_id", done.rusheeId!);
  [resume, transcript] = [data!.find((f) => f.kind === "resume")!, data!.find((f) => f.kind === "transcript")!];
}, 180_000);

afterAll(async () => {
  if (cycleId) expect((await admin.client.rpc("delete_test_cycle", { p_cycle_id: cycleId })).error).toBeNull();
});

describe("reading", () => {
  it("test cycles come with submitted, started and missing applications", async () => {
    const { data } = await svc.from("applications").select("status, rushees!inner(cycle_id)").eq("rushees.cycle_id", cycleId);
    expect(data!.filter((a) => a.status === "submitted").length).toBeGreaterThan(2);
    expect(questions).toHaveLength(2);
  });

  it("an active reads submitted answers and resumes, never a draft or a transcript row", async () => {
    const files = await visibleRows(active.client, "application_files");
    expect(files.length).toBeGreaterThan(0);
    expect(files.every((f) => f.kind === "resume")).toBe(true);
    const apps = await visibleRows(active.client, "applications");
    expect(apps.some((a) => a.rushee_id === done.rusheeId)).toBe(true);
    expect(apps.every((a) => a.submitted_at !== null)).toBe(true);
    expect((await active.client.from("application_files").select("id", { count: "exact", head: true }).eq("kind", "transcript")).count).toBe(0);
  });

  it("only the owner and admins can open a transcript, and everyone else gets the same answer as for a missing file", async () => {
    const nobody = await createUser();
    const open = async (c: Client, id: string) => (await c.rpc("open_application_file", { p_file_id: id })).error?.message;
    const missing = await open(active.client, crypto.randomUUID());
    expect(missing).toBe("File not found");
    for (const c of [active.client, pending.client, me.client, cut.client, nobody.client]) expect(await open(c, transcript.id)).toBe(missing);
    for (const c of [pending.client, me.client, cut.client, nobody.client]) expect(await open(c, resume.id)).toBe(missing);
    expect(await open(anonClient(), transcript.id)).toBeTruthy();
    expect((await active.client.rpc("open_application_file", { p_file_id: resume.id })).data).toEqual([{ bucket: "resumes", path: resume.storage_path }]);
    expect((await done.client.rpc("open_application_file", { p_file_id: transcript.id })).error).toBeNull();
    const log = () => runSql("select actor_user_id, details from public.audit_log where action = 'transcript.view' and target_id = $1", [transcript.id]);
    expect(await log(), "refusals and the owner are not admin views").toEqual([]);
    for (let i = 0; i < 2; i++) expect((await admin.client.rpc("open_application_file", { p_file_id: transcript.id })).data).toEqual([{ bucket: "transcripts", path: transcript.storage_path }]);
    expect(await log()).toEqual(Array(2).fill({ actor_user_id: admin.id, details: { rushee_id: done.rusheeId } }));
  });

  it("nobody reaches either bucket with their own session, admins and the owner included", async () => {
    for (const c of [active.client, admin.client, done.client, me.client, anonClient()]) {
      for (const [bucket, path] of [["resumes", resume.storage_path], ["transcripts", transcript.storage_path]]) {
        const b = c.storage.from(bucket);
        expect((await b.download(path)).data).toBeNull();
        expect((await b.createSignedUrl(path, 60)).data?.signedUrl).toBeUndefined();
        expect((await b.list(path.slice(0, path.lastIndexOf("/")))).data ?? []).toEqual([]);
        expect((await b.upload(`${cycleId}/${done.rusheeId}/x.pdf`, fakePdf("x"), { contentType: "application/pdf" })).error).not.toBeNull();
        expect((await b.createSignedUploadUrl(`${cycleId}/${done.rusheeId}/y.pdf`)).error).not.toBeNull();
        await b.remove([path]);
        expect((await fetch(b.getPublicUrl(path).data.publicUrl)).ok).toBe(false);
      }
    }
    expect((await svc.storage.from("transcripts").download(transcript.storage_path)).data, "still there").not.toBeNull();
  });

  it("a rushee reads only their own, and someone not moving on or with no role reads nothing", async () => {
    expect((await visibleRows(done.client, "applications")).map((a) => a.rushee_id)).toEqual([done.rusheeId]);
    expect((await visibleRows(done.client, "application_files")).map((f) => f.kind).sort()).toEqual(["resume", "transcript"]);
    for (const c of [cut.client, pending.client, anonClient()]) {
      for (const t of ["applications", "application_files", "application_questions"]) expect(await visibleRows(c, t)).toEqual([]);
    }
  });

  it("nobody writes the tables directly, and only admins change questions", async () => {
    const row = (await svc.from("applications").select("id").eq("rushee_id", done.rusheeId!).single()).data!;
    for (const c of [done.client, active.client, admin.client]) {
      expect((await c.from("applications").update({ status: "draft" }).eq("id", row.id).select()).error).not.toBeNull();
      expect((await c.from("applications").insert({ rushee_id: me.rusheeId! })).error).not.toBeNull();
      expect((await c.from("application_files").delete().eq("id", transcript.id).select()).error).not.toBeNull();
      expect((await c.rpc("attach_application_file", { p_rushee_id: me.rusheeId!, p_kind: "resume", p_path: resume.storage_path, p_name: "x", p_size: 1 })).error).not.toBeNull();
    }
    for (const c of [me.client, active.client]) {
      expect((await c.from("application_questions").insert({ cycle_id: cycleId, prompt: "Mine" })).error).not.toBeNull();
      expect((await c.from("application_questions").update({ prompt: "Mine" }).eq("id", questions[0]).select()).data ?? []).toEqual([]);
      expect((await c.from("application_questions").delete().eq("id", questions[0]).select()).data ?? []).toEqual([]);
      expect((await c.from("cycles").update({ application_deadline: null }).eq("id", cycleId).select()).data ?? []).toEqual([]);
      expect((await c.rpc("reopen_application", { p_rushee_id: done.rusheeId! })).error).not.toBeNull();
    }
  });
});

describe("applying", () => {
  it("opens on the Cut 2 release and not before, and the refusal is the same whatever was decided", async () => {
    await inRollback(async (db) => {
      const tell = async (p: Persona) => {
        await actAs(db, p.id);
        const rows = (await db.query("select * from public.my_application()")).rows;
        await refused(db, SAVE, [p.rusheeId, full()], /^The application is not open$/);
        await refused(db, SUBMIT, [p.rusheeId, full()], /^The application is not open$/);
        await asOwner(db);
        return rows;
      };
      expect(await tell(cut)).toEqual([]);
      // The cut is made and not released: both are told the same thing.
      await db.query("update public.rushee_releases set released_status = 'invited_next_round', released_round = 3 where rushee_id = any($1)", [[me.rusheeId, cut.rusheeId]]);
      expect(await tell(me)).toEqual(await tell(cut));
    });
  });

  it("saves only the answers sent, and only into the signed in rushee's application", async () => {
    await inRollback(async (db) => {
      await actAs(db, me.id);
      await db.query(SAVE, [me.rusheeId, { [questions[0]]: "One", [questions[1]]: "Two" }]);
      await db.query(SAVE, [me.rusheeId, { [questions[1]]: "Two, changed", [crypto.randomUUID()]: "No such question" }]);
      const [app] = (await db.query("select * from public.my_application()")).rows;
      expect(app).toMatchObject({ status: "draft", editable: true, answers: { [questions[0]]: "One", [questions[1]]: "Two, changed" } });
      expect(Object.keys(app.answers)).toHaveLength(2);
      await refused(db, SAVE, [done.rusheeId, full()], /someone else/);
      await refused(db, SUBMIT, [done.rusheeId, full()], /someone else/);
    });
  });

  it("submits only when complete, then locks until an admin reopens it", async () => {
    await inRollback(async (db) => {
      await actAs(db, me.id);
      await db.query(SAVE, [me.rusheeId, full()]);
      await refused(db, SUBMIT, [me.rusheeId, { [questions[1]]: " \n " }], /Answer every question/);
      await refused(db, SUBMIT, [me.rusheeId, { [questions[1]]: "x".repeat(1501) }], /too long/);
      await refused(db, SUBMIT, [me.rusheeId, full()], /Add your resume/);
      await asOwner(db);
      await addFiles(db, me.rusheeId!, ["resume"]);
      await actAs(db, me.id);
      await refused(db, SUBMIT, [me.rusheeId, full()], /Add your transcript/);
      await asOwner(db);
      await addFiles(db, me.rusheeId!, ["transcript"]);
      await actAs(db, active.id);
      expect((await db.query("select 1 from public.applications where rushee_id = $1", [me.rusheeId])).rows, "a draft is private").toEqual([]);
      await asOwner(db);
      await actAs(db, me.id);
      await db.query(SUBMIT, [me.rusheeId, full()]);
      await refused(db, SAVE, [me.rusheeId, full()], /Already submitted/);
      await refused(db, SUBMIT, [me.rusheeId, full()], /Already submitted/);
      await asOwner(db);
      await refused(db, "select public.attach_application_file($1, 'resume', 'x', 'x', 1)", [me.rusheeId], /Already submitted/);

      // Reopened after the deadline: it can still be sent.
      await setNow(db, "2027-01-15T12:00:00Z");
      await actAs(db, admin.id);
      await db.query("select public.reopen_application($1)", [me.rusheeId]);
      await db.query("select public.reopen_application($1)", [me.rusheeId]);
      await refused(db, "select public.reopen_application($1)", [cut.rusheeId], /not open to this rushee/);
      await asOwner(db);
      expect((await db.query("select actor_user_id from public.audit_log where action = 'application.reopen' and details ->> 'rushee_id' = $1", [me.rusheeId])).rows).toEqual([{ actor_user_id: admin.id }]);
      await actAs(db, me.id);
      await db.query(SUBMIT, [me.rusheeId, { ...full(), [questions[0]]: "Better" }]);
      expect((await db.query("select status, answers from public.my_application()")).rows[0]).toMatchObject({ status: "submitted", answers: { [questions[0]]: "Better" } });
    });
  });

  it("closes at the deadline, by the cycle's clock", async () => {
    await inRollback(async (db) => {
      await setNow(db, "2027-01-15T08:00:00Z"); // 12:00 AM on January 15 in Los Angeles
      await actAs(db, me.id);
      expect((await db.query("select editable from public.my_application()")).rows).toEqual([{ editable: false }]);
      await refused(db, SAVE, [me.rusheeId, full()], /deadline has passed/);
      await asOwner(db);
      await refused(db, "select public.attach_application_file($1, 'resume', 'x', 'x', 1)", [me.rusheeId], /deadline has passed/);
      await db.query("update public.cycles set application_deadline = null where id = $1", [cycleId]);
      await actAs(db, me.id);
      await db.query(SAVE, [me.rusheeId, full()]);
    });
  });

  it("the deadline is 11:59 PM Pacific on the day of Aftermath, follows its date, and keeps an admin's own choice", async () => {
    await inRollback(async (db) => {
      const deadline = async () => (await db.query("select application_deadline as d from public.cycles where id = $1", [cycleId])).rows[0].d?.toISOString() ?? null;
      const move = (at: string | null) => db.query("update public.events set starts_at = $2, ends_at = null where cycle_id = $1 and round_number = 4", [cycleId, at]);
      expect(await deadline()).toBe("2027-01-15T07:59:00.000Z");
      await actAs(db, admin.id);
      await move("2027-01-17T02:00:00Z"); // 6 PM on January 16
      expect(await deadline()).toBe("2027-01-17T07:59:00.000Z");
      await move("2027-04-02T01:00:00Z"); // daylight time
      expect(await deadline()).toBe("2027-04-02T06:59:00.000Z");
      await db.query("update public.cycles set application_deadline = '2027-01-20T20:00:00Z' where id = $1", [cycleId]);
      await move("2027-01-18T02:00:00Z");
      expect(await deadline()).toBe("2027-01-20T20:00:00.000Z");
    });
  });

  it("questions can change until the first application is submitted", async () => {
    expect((await admin.client.from("application_questions").update({ prompt: "Changed" }).eq("id", questions[0]).select()).error?.message).toMatch(/already submitted/);
    expect((await admin.client.from("application_questions").insert({ cycle_id: cycleId, prompt: "Another" })).error?.message).toMatch(/already submitted/);
    await inRollback(async (db) => {
      await db.query("delete from public.applications where rushee_id in (select id from public.rushees where cycle_id = $1)", [cycleId]);
      await actAs(db, admin.id);
      await db.query("insert into public.application_questions (cycle_id, prompt, sort_order) values ($1, 'Another', 4)", [cycleId]);
      await db.query("update public.application_questions set prompt = 'Changed' where id = $1", [questions[0]]);
      await db.query("delete from public.application_questions where id = $1", [questions[1]]);
      expect((await db.query("select prompt from public.application_questions where cycle_id = $1", [cycleId])).rows).toHaveLength(2);
    });
  });

  it("an upload goes to storage by a one time link, is checked, and replaces the last one", async () => {
    const put = (url: string, body: BodyInit, type = "application/pdf") => fetch(url, { method: "PUT", body, headers: { "content-type": type } });
    const upload = async (body: Buffer) => {
      const to = (await uploadLink(cycleId, me.rusheeId!, "resume"))!;
      expect((await put(to.url, new Uint8Array(body))).ok).toBe(true);
      return to;
    };
    const stored = async () => (await svc.storage.from("resumes").list(`${cycleId}/${me.rusheeId}`)).data!.map((f) => f.name);

    const bad = await upload(Buffer.from("<html>hello</html>"));
    expect(await attachFile(me.rusheeId!, "resume", bad.path, "cv.pdf")).toBe("not a pdf");
    expect(await stored()).toEqual([]);
    const wrongType = (await uploadLink(cycleId, me.rusheeId!, "resume"))!;
    expect((await put(wrongType.url, "<html>", "text/html")).ok).toBe(false);

    const first = await upload(fakePdf("one"));
    expect(await attachFile(me.rusheeId!, "resume", first.path, "one.pdf")).toBeNull();
    expect((await put(first.url, new Uint8Array(fakePdf("swapped")))).ok, "the link cannot replace the file").toBe(false);
    const second = await upload(fakePdf("two"));
    expect(await attachFile(me.rusheeId!, "resume", second.path, "two.pdf")).toBeNull();
    expect(await stored()).toEqual([second.path.split("/").pop()]);
    expect((await visibleRows(me.client, "application_files")).map((f) => f.file_name)).toEqual(["two.pdf"]);
    // Someone else's folder is refused by the database too.
    expect((await svc.rpc("attach_application_file", { p_rushee_id: me.rusheeId!, p_kind: "resume", p_path: resume.storage_path, p_name: "x", p_size: 1 })).error?.message).toBe("File not found");
  });
});

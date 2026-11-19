// Phase 0 access tests: UCLA only sign in, roles, member approval, audit_log.
// Every "must be impossible" case tries the forbidden thing and asserts it fails.
import { beforeAll, describe, expect, it } from "vitest";
import {
  actAs,
  anonClient,
  createMember,
  createUser,
  inRollback,
  latestOtpCode,
  publicTables,
  serviceClient,
  testEmail,
  visibleRows,
  type TestUser,
} from "../helpers";

type MemberUser = Awaited<ReturnType<typeof createMember>>;

describe("every table has RLS", () => {
  it("RLS is enabled and has at least one policy on every public table", async () => {
    const { data, error } = await serviceClient().rpc("rls_report");
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(0);
    for (const row of data!) {
      expect(row.rls_enabled, `${row.table_name} has RLS disabled`).toBe(true);
      expect(row.policy_count, `${row.table_name} has no policies`).toBeGreaterThan(0);
    }
  });

  it("only the service role can run the RLS report", async () => {
    const user = await createUser();
    expect((await user.client.rpc("rls_report")).error).not.toBeNull();
    expect((await anonClient().rpc("rls_report")).error).not.toBeNull();
  });
});

describe("sign in is UCLA only", () => {
  const rejected = [
    "someone@gmail.com",
    "someone@cs.ucla.edu",
    "someone@ucla.edu.evil.com",
    "someone@notucla.edu",
    "some@one@ucla.edu",
  ];

  it.each(rejected)("OTP sign in is rejected for %s", async (email) => {
    const { error } = await anonClient().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    expect(error).not.toBeNull();
    const { data } = await serviceClient().from("profiles").select("user_id").eq("email", email.toLowerCase());
    expect(data).toEqual([]);
  });

  it("the admin API cannot create a non UCLA user either", async () => {
    const { error } = await serviceClient().auth.admin.createUser({
      email: testEmail("gmail.com"),
      password: "test-password-1234",
      email_confirm: true,
    });
    expect(error).not.toBeNull();
  });

  it("an existing user cannot change their email to a non UCLA address", async () => {
    const user = await createUser();
    const { error } = await serviceClient().auth.admin.updateUserById(user.id, {
      email: testEmail("gmail.com"),
      email_confirm: true,
    });
    expect(error).not.toBeNull();
    const { data } = await serviceClient().from("profiles").select("email").eq("user_id", user.id).single();
    expect(data!.email).toBe(user.email);
  });

  it.each(["ucla.edu", "g.ucla.edu"])("users with @%s are allowed and get a profile", async (domain) => {
    const user = await createUser(domain);
    const { data } = await serviceClient().from("profiles").select("email").eq("user_id", user.id).single();
    expect(data!.email).toBe(user.email);
  });

  it("domain matching ignores case", async () => {
    const { data } = await anonClient().rpc("is_allowed_email", { p_email: "Someone@G.UCLA.EDU" });
    expect(data).toBe(true);
  });

  it("the full OTP flow works for a UCLA email", async () => {
    const email = testEmail("ucla.edu");
    const client = anonClient();
    const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    expect(error).toBeNull();
    const token = await latestOtpCode(email);
    const { data, error: verifyError } = await client.auth.verifyOtp({ email, token, type: "email" });
    expect(verifyError).toBeNull();
    expect(data.session).not.toBeNull();
  });
});

describe("anonymous visitors", () => {
  it("cannot read any table", async () => {
    for (const table of await publicTables()) {
      expect(await visibleRows(anonClient(), table), table).toEqual([]);
    }
  });

  it("cannot call member functions", async () => {
    const anon = anonClient();
    expect((await anon.rpc("request_active_access", { p_full_name: "X" })).error).not.toBeNull();
    expect((await anon.rpc("bootstrap_admin", { p_email: "x@ucla.edu" })).error).not.toBeNull();
  });
});

describe("signed in user with no role", () => {
  let user: TestUser;
  let other: MemberUser;

  beforeAll(async () => {
    other = await createMember("active", "approved");
    user = await createUser();
  });

  it("sees only their own profile and nothing else", async () => {
    for (const table of await publicTables()) {
      const rows = await visibleRows(user.client, table);
      if (table === "profiles") {
        expect(rows.map((r) => r.user_id)).toEqual([user.id]);
      } else {
        expect(rows, table).toEqual([]);
      }
    }
    expect(other.id).toBeDefined();
  });
});

describe("pending member", () => {
  let pending: TestUser;
  let pendingMemberId: string;
  let active: MemberUser;
  let admin: MemberUser;

  beforeAll(async () => {
    admin = await createMember("admin", "approved");
    active = await createMember("active", "approved");
    pending = await createUser();
    const { data, error } = await pending.client.rpc("request_active_access", {
      p_full_name: "Pat Pending",
      p_preferred_name: "Pat",
    });
    expect(error).toBeNull();
    pendingMemberId = data!.id;
  });

  it("request_active_access creates a pending active row", async () => {
    const { data } = await pending.client.from("members").select("*").eq("user_id", pending.id).single();
    expect(data).toMatchObject({ role: "active", status: "pending", is_new_initiate: false });
  });

  it("cannot request access twice", async () => {
    const { error } = await pending.client.rpc("request_active_access", { p_full_name: "Again" });
    expect(error).not.toBeNull();
  });

  it("sees nothing except their own profile and their own pending row", async () => {
    for (const table of await publicTables()) {
      const rows = await visibleRows(pending.client, table);
      if (table === "profiles" || table === "members") {
        expect(rows.map((r) => r.user_id), table).toEqual([pending.id]);
      } else {
        expect(rows, table).toEqual([]);
      }
    }
  });

  it("cannot read another member's profile by id", async () => {
    const { data } = await pending.client.from("profiles").select("*").eq("user_id", active.id);
    expect(data ?? []).toEqual([]);
  });

  it("cannot approve themselves", async () => {
    const { error } = await pending.client.rpc("approve_member", { p_member_id: pendingMemberId });
    expect(error).not.toBeNull();
  });

  it("cannot make themselves admin", async () => {
    expect((await pending.client.rpc("set_member_role", { p_member_id: pendingMemberId, p_role: "admin" })).error)
      .not.toBeNull();
  });

  it("cannot update their members row directly", async () => {
    await pending.client.from("members").update({ status: "approved", role: "admin" }).eq("id", pendingMemberId);
    const { data } = await serviceClient().from("members").select("role, status").eq("id", pendingMemberId).single();
    expect(data).toEqual({ role: "active", status: "pending" });
  });

  it("cannot insert a members row directly", async () => {
    const other = await createUser();
    const { error } = await other.client
      .from("members")
      .insert({ user_id: other.id, role: "admin", status: "approved" });
    expect(error).not.toBeNull();
    const { data } = await serviceClient().from("members").select("id").eq("user_id", other.id);
    expect(data).toEqual([]);
  });

  it("cannot use the bootstrap function", async () => {
    const { error } = await pending.client.rpc("bootstrap_admin", { p_email: pending.email });
    expect(error).not.toBeNull();
  });

  it("cannot change their email through the profile", async () => {
    await pending.client.from("profiles").update({ email: "x@ucla.edu" }).eq("user_id", pending.id);
    const { data } = await serviceClient().from("profiles").select("email").eq("user_id", pending.id).single();
    expect(data!.email).toBe(pending.email);
  });

  it("can update their own name", async () => {
    const { error } = await pending.client.from("profiles").update({ pronouns: "they/them" }).eq("user_id", pending.id);
    expect(error).toBeNull();
  });

  it("becomes approved when an admin approves them, and it is audited", async () => {
    const { error } = await admin.client.rpc("approve_member", { p_member_id: pendingMemberId });
    expect(error).toBeNull();

    const { data: me } = await pending.client.from("members").select("status").eq("user_id", pending.id).single();
    expect(me!.status).toBe("approved");

    const { data: log } = await admin.client
      .from("audit_log")
      .select("*")
      .eq("target_id", pendingMemberId)
      .eq("action", "member.approve");
    expect(log).toHaveLength(1);
    expect(log![0].actor_user_id).toBe(admin.id);

    // Now approved, they can see other approved members' profiles.
    const { data: profiles } = await pending.client.from("profiles").select("user_id").eq("user_id", active.id);
    expect(profiles).toHaveLength(1);
  });
});

describe("approved active", () => {
  let active: MemberUser;
  let pending: MemberUser;
  let plain: TestUser;

  beforeAll(async () => {
    active = await createMember("active", "approved");
    pending = await createMember("active", "pending");
    plain = await createUser();
  });

  it("reads approved members' profiles but not pending or unaffiliated users", async () => {
    const { data } = await active.client
      .from("profiles")
      .select("user_id")
      .in("user_id", [active.id, pending.id, plain.id]);
    expect(data!.map((r) => r.user_id)).toEqual([active.id]);
  });

  it("cannot read other members rows", async () => {
    const rows = await visibleRows(active.client, "members");
    expect(rows.map((r) => r.user_id)).toEqual([active.id]);
  });

  it("cannot read the audit log", async () => {
    expect(await visibleRows(active.client, "audit_log")).toEqual([]);
  });

  it("cannot approve a pending member", async () => {
    const { error } = await active.client.rpc("approve_member", { p_member_id: pending.member.id });
    expect(error).not.toBeNull();
    const { data } = await serviceClient().from("members").select("status").eq("id", pending.member.id).single();
    expect(data!.status).toBe("pending");
  });

  it("cannot promote themselves or flag new initiates", async () => {
    expect((await active.client.rpc("set_member_role", { p_member_id: active.member.id, p_role: "admin" })).error)
      .not.toBeNull();
    expect((await active.client.rpc("set_new_initiate", { p_member_id: active.member.id, p_value: true })).error)
      .not.toBeNull();
    const { data } = await serviceClient().from("members").select("role, is_new_initiate").eq("id", active.member.id).single();
    expect(data).toEqual({ role: "active", is_new_initiate: false });
  });

  it("cannot revoke another member", async () => {
    const other = await createMember("active", "approved");
    expect((await active.client.rpc("revoke_member", { p_member_id: other.member.id })).error).not.toBeNull();
  });

  it("cannot edit another user's profile", async () => {
    const other = await createMember("active", "approved");
    await active.client.from("profiles").update({ full_name: "Hacked" }).eq("user_id", other.id);
    const { data } = await serviceClient().from("profiles").select("full_name").eq("user_id", other.id).single();
    expect(data!.full_name).not.toBe("Hacked");
  });
});

describe("admin", () => {
  let admin: MemberUser;

  beforeAll(async () => {
    admin = await createMember("admin", "approved");
  });

  it("can read all members and profiles", async () => {
    const pending = await createMember("active", "pending");
    const { data: members } = await admin.client.from("members").select("id").eq("id", pending.member.id);
    expect(members).toHaveLength(1);
    const { data: profiles } = await admin.client.from("profiles").select("user_id").eq("user_id", pending.id);
    expect(profiles).toHaveLength(1);
  });

  it("can promote, demote, flag and revoke, and each is audited", async () => {
    const m = await createMember("active", "approved");
    expect((await admin.client.rpc("set_member_role", { p_member_id: m.member.id, p_role: "admin" })).error).toBeNull();
    expect((await admin.client.rpc("set_member_role", { p_member_id: m.member.id, p_role: "active" })).error).toBeNull();
    expect((await admin.client.rpc("set_new_initiate", { p_member_id: m.member.id, p_value: true })).error).toBeNull();
    expect((await admin.client.rpc("revoke_member", { p_member_id: m.member.id })).error).toBeNull();

    const { data: log } = await admin.client
      .from("audit_log")
      .select("action")
      .eq("target_id", m.member.id)
      .order("created_at");
    expect(log!.map((r) => r.action)).toEqual([
      "member.set_role",
      "member.set_role",
      "member.set_new_initiate",
      "member.revoke",
    ]);

    // A revoked member loses access to other members' profiles.
    const { data } = await m.client.from("profiles").select("user_id").eq("user_id", admin.id);
    expect(data).toEqual([]);
  });

  it("cannot change a pending member's role before approving them", async () => {
    const pending = await createMember("active", "pending");
    const { error } = await admin.client.rpc("set_member_role", { p_member_id: pending.member.id, p_role: "admin" });
    expect(error).not.toBeNull();
  });

  it("cannot edit or delete audit log rows", async () => {
    const { data: rows } = await admin.client.from("audit_log").select("id").limit(1);
    const id = rows![0].id;
    await admin.client.from("audit_log").update({ action: "tampered" }).eq("id", id);
    await admin.client.from("audit_log").delete().eq("id", id);
    // Not even the service role can change it.
    expect((await serviceClient().from("audit_log").update({ action: "tampered" }).eq("id", id)).error).not.toBeNull();
    expect((await serviceClient().from("audit_log").delete().eq("id", id)).error).not.toBeNull();
    const { data } = await serviceClient().from("audit_log").select("action").eq("id", id).single();
    expect(data!.action).not.toBe("tampered");
  });

  it("cannot remove the last admin", async () => {
    await inRollback(async (db) => {
      // Leave this admin as the only one, then try to revoke and demote them.
      await db.query("update public.members set role = 'active' where role = 'admin' and id <> $1", [admin.member.id]);
      await actAs(db, admin.id);
      await db.query("savepoint s");
      await expect(db.query("select public.revoke_member($1)", [admin.member.id])).rejects.toThrow(/last admin/);
      await db.query("rollback to savepoint s");
      await expect(db.query("select public.set_member_role($1, 'active')", [admin.member.id])).rejects.toThrow(
        /last admin/,
      );
    });
  });

  it("deleting the last admin's account is blocked too", async () => {
    await inRollback(async (db) => {
      await db.query("update public.members set role = 'active' where role = 'admin' and id <> $1", [admin.member.id]);
      await expect(db.query("delete from auth.users where id = $1", [admin.id])).rejects.toThrow(/last admin/);
    });
  });
});

describe("admin bootstrap", () => {
  it("does nothing once an admin exists", async () => {
    await createMember("admin", "approved");
    const user = await createUser();
    const { error } = await serviceClient().rpc("bootstrap_admin", { p_email: user.email });
    expect(error?.message).toMatch(/already exists/);
  });

  it("promotes the named user when there is no admin yet", async () => {
    const user = await createUser();
    await inRollback(async (db) => {
      // Simulate a fresh database: no admins.
      await db.query("alter table public.members disable trigger members_guard_last_admin");
      await db.query("delete from public.members");
      await db.query("alter table public.members enable trigger members_guard_last_admin");
      await db.query("set local role service_role");
      const { rows } = await db.query("select * from public.bootstrap_admin($1)", [user.email.toUpperCase()]);
      expect(rows[0]).toMatchObject({ user_id: user.id, role: "admin", status: "approved" });
      const { rows: log } = await db.query(
        "select actor_user_id from public.audit_log where action = 'member.bootstrap_admin' and target_id = $1",
        [rows[0].id],
      );
      expect(log).toEqual([{ actor_user_id: null }]);
    });
  });

  it("fails for an email that has never signed in", async () => {
    await inRollback(async (db) => {
      await db.query("alter table public.members disable trigger members_guard_last_admin");
      await db.query("delete from public.members");
      await db.query("alter table public.members enable trigger members_guard_last_admin");
      await db.query("set local role service_role");
      await expect(db.query("select public.bootstrap_admin('nobody.here@ucla.edu')")).rejects.toThrow(/Sign in once/);
    });
  });
});

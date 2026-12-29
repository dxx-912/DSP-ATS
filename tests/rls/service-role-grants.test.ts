import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { inRollback } from "../helpers";

const dir = path.resolve(import.meta.dirname, "../../supabase/migrations");
const FIRST = "20261216000001_service_role_grants.sql";
// That migration, then the table grants each later migration makes for its own tables.
const migration = [
  readFileSync(path.join(dir, FIRST), "utf8"),
  ...readdirSync(dir)
    .filter((f) => f.endsWith(".sql") && f > FIRST)
    .sort()
    .flatMap((f) => readFileSync(path.join(dir, f), "utf8").match(/^grant [^;]* on table [^;]* to service_role;/gm) ?? []),
].join("\n");

type Row = { name: string; s: boolean; i: boolean; u: boolean; d: boolean };

// The local stack grants everything by default, which hides missing grants. Strip them
// first, as on a hosted project, then check the migrations alone are enough.
test("the service role gets table access from the migrations, not from defaults", async () => {
  const { before, after, clientChanges } = await inRollback(async (db) => {
    const read = async () =>
      (
        await db.query<Row>(`
          select c.relname as name,
            has_table_privilege('service_role', c.oid, 'select') as s,
            has_table_privilege('service_role', c.oid, 'insert') as i,
            has_table_privilege('service_role', c.oid, 'update') as u,
            has_table_privilege('service_role', c.oid, 'delete') as d
          from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          order by 1`)
      ).rows;
    const clientGrants = async () =>
      JSON.stringify(
        (
          await db.query(`
            select grantee, table_name, privilege_type from information_schema.role_table_grants
            where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3`)
        ).rows,
      );

    await db.query("alter default privileges in schema public revoke all on tables from service_role");
    await db.query("revoke all on all tables in schema public from service_role");
    const before = await read();
    const clientBefore = await clientGrants();
    await db.query(migration);
    await db.query("create table public.grant_probe (id int)");
    const after = await read();
    await db.query("drop table public.grant_probe");
    return { before, after, clientChanges: clientBefore !== (await clientGrants()) };
  });

  expect(before.length).toBeGreaterThan(0);
  expect(before.every((r) => !r.s && !r.i && !r.u && !r.d)).toBe(true);
  expect(after.map((r) => r.name)).toContain("grant_probe");
  for (const r of after) {
    const writable = r.name !== "audit_log";
    expect(r).toEqual({ name: r.name, s: true, i: true, u: writable, d: writable });
  }
  expect(clientChanges).toBe(false);
});

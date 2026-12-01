import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { describeDb, useTestDatabase } from "./db";

/** RM-0402: the migrated schema, as Postgres sees it. Update the snapshot only with a new migration. */

describeDb("schema (Postgres)", () => {
  const t = useTestDatabase();
  const q = async <T>(query: ReturnType<typeof sql>) => [...((await t.handle.db.execute(query)) as unknown as T[])];

  it("matches the expected tables, columns, indexes and constraints", async () => {
    const columns = await q<{ t: string; c: string; type: string; nullable: string; def: string | null }>(sql`
      select table_name as t, column_name as c, data_type as type, is_nullable as nullable,
             column_default as def
      from information_schema.columns where table_schema = 'public'
      order by table_name, ordinal_position`);
    const indexes = await q<{ name: string }>(sql`
      select tablename || '.' || indexname as name from pg_indexes where schemaname = 'public' order by 1`);
    const constraints = await q<{ name: string }>(sql`
      select conrelid::regclass::text || '.' || conname || ' (' || contype::text || ')' as name
      from pg_constraint where connamespace = 'public'::regnamespace order by 1`);
    const tables = [...new Set(columns.map((c) => c.t))];
    const shape = Object.fromEntries(
      tables.map((table) => [
        table,
        columns
          .filter((c) => c.t === table)
          .map((c) => `${c.c} ${c.type}${c.nullable === "NO" ? " not null" : ""}${c.def ? ` = ${c.def}` : ""}`),
      ]),
    );
    expect({ shape, indexes: indexes.map((i) => i.name), constraints: constraints.map((c) => c.name) }).toMatchSnapshot();
  });

  it("enables row-level security on every table", async () => {
    const rows = await q<{ relname: string; rls: boolean }>(sql`
      select relname, relrowsecurity as rls from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not like '__drizzle%'`);
    expect(rows.length).toBe(12);
    expect(rows.filter((r) => !r.rls)).toEqual([]);
  });

  it("keeps updated_at current", async () => {
    await t.handle.db.execute(sql`insert into repositories (owner, name) values ('ts', 'repo')`);
    const before = await q<{ u: Date }>(sql`select updated_at as u from repositories where name = 'repo'`);
    await new Promise((r) => setTimeout(r, 20));
    await t.handle.db.execute(sql`update repositories set stars = 1 where name = 'repo'`);
    const after = await q<{ u: Date }>(sql`select updated_at as u from repositories where name = 'repo'`);
    expect(new Date(after[0]!.u).getTime()).toBeGreaterThan(new Date(before[0]!.u).getTime());
  });

  it("rejects malformed SHAs and statuses", async () => {
    await expect(t.handle.db.execute(sql`insert into repositories (owner, name, head_sha) values ('x', 'y', 'nope')`)).rejects.toThrow();
    await expect(t.handle.db.execute(sql`insert into jobs (kind, payload) values ('mine_bitcoin', '{}')`)).rejects.toThrow();
  });
});

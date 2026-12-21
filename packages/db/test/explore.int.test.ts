import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listExplore, listExploreFrameworks } from "../src/explore";
import { describeDb, sha, useTestDatabase } from "./db";

/** RM-0803: featured repositories with their newest ready map, filtered and paginated. */

describeDb("explore (Postgres)", () => {
  const t = useTestDatabase();
  const q = async <T>(query: ReturnType<typeof sql>) => [...((await t.handle.db.execute(query)) as unknown as T[])];
  const stats = (frameworks: string[], files: number) =>
    JSON.stringify({
      files,
      sourceFiles: files,
      edges: files * 2,
      packages: 3,
      cycles: 0,
      entryPoints: 1,
      loc: files * 10,
      languages: {},
      frameworks,
      truncated: false,
      hotspots: [],
      entryPointPaths: [],
    });

  async function repo(name: string, rank: number | null, extra: { isPrivate?: boolean; blocked?: string } = {}) {
    const [row] = await q<{ id: string }>(
      sql`insert into repositories (owner, name, featured_rank, is_private, blocked_reason, stars)
          values ('ex', ${name}, ${rank}, ${extra.isPrivate ?? false}, ${extra.blocked ?? null}, 100) returning id`,
    );
    return row!.id;
  }
  async function snap(repoId: string, key: string, status: string, frameworks: string[], files: number, daysAgo: number) {
    await q(sql`insert into snapshots (repository_id, commit_sha, engine_compat, status, stats, finished_at)
                values (${repoId}, ${sha(key)}, 2, ${status}, ${status === "ready" ? stats(frameworks, files) : null}::jsonb,
                        now() - (${daysAgo} * interval '1 day'))`);
  }

  it("lists public featured repos with a ready map, in rank order, newest snapshot first", async () => {
    await q(sql`delete from repositories`);
    const a = await repo("a", 1);
    const b = await repo("b", 2);
    const c = await repo("c", 3);
    const hidden = await repo("hidden", 4, { isPrivate: true });
    const blocked = await repo("blocked", 5, { blocked: "takedown" });
    const notFeatured = await repo("plain", null);
    const unmapped = await repo("unmapped", 6);

    await snap(a, "a-old", "ready", ["vite"], 10, 5);
    await snap(a, "a-new", "ready", ["next", "react"], 20, 1);
    await snap(a, "a-failed", "failed", [], 0, 0);
    await snap(b, "b", "ready", ["vite"], 30, 2);
    await snap(c, "c", "ready", ["next"], 40, 2);
    for (const id of [hidden, blocked, notFeatured]) await snap(id, `x-${id}`, "ready", ["next"], 5, 1);
    await snap(unmapped, "u", "queued", [], 0, 0);

    const all = await listExplore(t.handle.db);
    expect(all.items.map((i) => i.name)).toEqual(["a", "b", "c"]);
    expect(all.nextCursor).toBeNull();
    // The newest ready snapshot wins, not an older or failed one.
    expect(all.items[0]).toMatchObject({ commitSha: sha("a-new"), stats: { files: 20, frameworks: ["next", "react"] } });

    const next = await listExplore(t.handle.db, { framework: "next" });
    expect(next.items.map((i) => i.name)).toEqual(["a", "c"]);

    const first = await listExplore(t.handle.db, { limit: 2 });
    expect(first.items.map((i) => i.name)).toEqual(["a", "b"]);
    expect(first.nextCursor).toBe(2);
    const second = await listExplore(t.handle.db, { limit: 2, cursor: first.nextCursor });
    expect(second.items.map((i) => i.name)).toEqual(["c"]);
    expect(second.nextCursor).toBeNull();

    expect(await listExploreFrameworks(t.handle.db)).toEqual([
      { framework: "next", count: 2 },
      { framework: "react", count: 1 },
      { framework: "vite", count: 1 },
    ]);
  });
});

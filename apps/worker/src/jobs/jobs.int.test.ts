import { readFileSync } from "node:fs";
import { ENGINE_COMPAT } from "@repomind/core";
import { ensureRepository, getRepositoryByFullName, getRepositoryById, listFeaturedRepositories } from "@repomind/db";
import { describeDb, useTestDatabase } from "@repomind/db/testing";
import { lsRefsRequestBody, pktLine } from "@repomind/github/server";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { silentLog, testStore } from "../../test/helpers";
import { runCleanup } from "./cleanup";
import { featuredListSchema, refreshFeatured, seedFeatured } from "./featured";
import { syncRepository } from "./repoSync";

/** RM-0503 metadata sync, RM-0507 featured seed and refresh, RM-0508 cleanup. */

const sha = (n: number) => n.toString(16).padStart(40, "a");

describeDb("worker jobs (Postgres)", () => {
  const t = useTestDatabase();
  const q = async <T>(query: ReturnType<typeof sql>) => [...((await t.handle.db.execute(query)) as unknown as T[])];

  it("cleanup deletes expired artifacts, then their rows, and is safe to re-run", async () => {
    const store = testStore();
    const [repo] = await q<{ id: string }>(sql`insert into repositories (owner, name) values ('clean', 'r') returning id`);
    const keys: string[] = [];
    for (let i = 1; i <= 7; i++) {
      const key = `g/2/r${repo!.id}/${sha(i)}.json`;
      keys.push(key);
      await store.putGraph(key, Buffer.from([0x1f, 0x8b]), { visibility: "public", sha256: "x" });
      await q(sql`insert into snapshots (repository_id, commit_sha, engine_compat, status, finished_at, artifact_key)
                  values (${repo!.id}, ${sha(i)}, 2, 'ready', now() - (${10 - i} * interval '1 day'), ${key})`);
    }
    // The oldest artifact is already gone from storage: its row must still be removed.
    await store.delete(keys[0]!, "public");
    const first = await runCleanup({ db: t.handle.db, store });
    expect(first).toMatchObject({ snapshots: 2, artifacts: 1 });
    expect([...store.objects.keys()].sort()).toEqual(keys.slice(2).map((k) => `public:${k}`).sort());
    expect(await runCleanup({ db: t.handle.db, store })).toMatchObject({ snapshots: 0, artifacts: 0 });
  });

  it("validates and seeds the featured repositories (200 or more), ranks included", async () => {
    const list = featuredListSchema.parse(JSON.parse(readFileSync(new URL("../../seed/featured.json", import.meta.url), "utf8")));
    expect(list.length).toBeGreaterThanOrEqual(200);
    expect(list.map((r) => r.rank)).toEqual(list.map((_, i) => i + 1));
    expect(() => featuredListSchema.parse([...list.slice(0, 2), { ...list[0]! }])).toThrow(/duplicate/);

    const small = list.slice(0, 3);
    expect(await seedFeatured({ db: t.handle.db, log: silentLog }, small)).toEqual({ seeded: 3, unfeatured: 0 });
    expect((await listFeaturedRepositories(t.handle.db)).map((r) => `${r.owner}/${r.name}`)).toEqual(small.map((r) => `${r.owner}/${r.repo}`));
    // Dropping one from the list un-features it.
    expect(await seedFeatured({ db: t.handle.db, log: silentLog }, small.slice(0, 2))).toEqual({ seeded: 2, unfeatured: 1 });
    const syncs = await q<{ n: number }>(sql`select count(*)::int as n from jobs where kind = 'repo_sync' and priority = 20`);
    expect(syncs[0]!.n).toBeGreaterThanOrEqual(2);
  });

  it("refreshes featured heads over ls-refs and enqueues snapshots for new commits only", async () => {
    await q(sql`update repositories set featured_rank = null`);
    const a = await ensureRepository(t.handle.db, "feat", "one");
    const b = await ensureRepository(t.handle.db, "feat", "gone");
    await q(sql`update repositories set featured_rank = 1 where id = ${a.id}`);
    await q(sql`update repositories set featured_rank = 2 where id = ${b.id}`);
    const head = sha(77);
    const fetch = (async (url: string | URL, init?: RequestInit) => {
      expect(String(init?.body)).toBe(lsRefsRequestBody(["HEAD"]));
      if (String(url).includes("/feat/one.git/")) return new Response(pktLine(`${head} HEAD symref-target:refs/heads/main\n`) + "0000");
      return new Response("", { status: 401 });
    }) as typeof globalThis.fetch;

    const first = await refreshFeatured({ db: t.handle.db, log: silentLog, fetch });
    expect(first).toMatchObject({ checked: 1, enqueued: 1, ready: 0 });
    expect(first.failed).toEqual([{ repo: "feat/gone", error: expect.stringContaining("not found") }]);
    expect((await getRepositoryById(t.handle.db, a.id))!.headSha).toBe(head);
    const [job] = await q<{ priority: number; payload: { reason: string } }>(sql`select priority, payload from jobs where kind = 'snapshot'`);
    expect(job).toMatchObject({ priority: 20, payload: { reason: "featured" } });

    // Same head again: the pending job is reused, nothing new is created.
    await refreshFeatured({ db: t.handle.db, log: silentLog, fetch });
    expect((await q<{ n: number }>(sql`select count(*)::int as n from snapshots where repository_id = ${a.id} and engine_compat = ${ENGINE_COMPAT}`))[0]!.n).toBe(1);
  });

  it("syncs metadata with ETags, adopting placeholder rows and following renames", async () => {
    const placeholder = await ensureRepository(t.handle.db, "oldorg", "thing");
    let etagSent: string | null = null;
    let answer: () => Response = () =>
      Response.json({ id: 70107786, name: "thing", owner: { login: "neworg" }, private: false, default_branch: "canary", stargazers_count: 1 }, { headers: { etag: '"v1"' } });
    const fetch = (async (_: unknown, init?: RequestInit) => {
      etagSent = new Headers(init?.headers).get("if-none-match");
      return answer();
    }) as unknown as typeof globalThis.fetch;
    const deps = { db: t.handle.db, log: silentLog, fetch };

    expect(await syncRepository(deps, placeholder.id)).toBe("moved");
    const renamed = (await getRepositoryByFullName(t.handle.db, "neworg", "thing"))!;
    expect(renamed).toMatchObject({ id: placeholder.id, githubRepoId: 70107786, defaultBranch: "canary", metadataEtag: '"v1"' });
    expect(await syncRepository(deps, placeholder.id)).toBe("fresh"); // < 24 h

    answer = () => new Response(null, { status: 304 });
    expect(await syncRepository(deps, placeholder.id, { force: true })).toBe("not_modified");
    expect(etagSent).toBe('"v1"');

    answer = () => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0", "retry-after": "30" } });
    await expect(syncRepository(deps, placeholder.id, { force: true })).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfterMs: 30_000 });
  });
});

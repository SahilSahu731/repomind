import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createDb } from "../src/client";
import { listWorkers, queueDepth, removeWorkerHeartbeat, snapshotOutcomes24h, tryAdvisoryLock, writeWorkerHeartbeat } from "../src/ops";
import { describeDb, sha, useTestDatabase } from "./db";

/** RM-0501 heartbeats and leadership; RM-0510 views on seeded data. */

describeDb("ops (Postgres)", () => {
  const t = useTestDatabase();

  it("writes, lists and removes worker heartbeats", async () => {
    const { db } = t.handle;
    const startedAt = new Date();
    await writeWorkerHeartbeat(db, { workerId: "w1", version: "abc", startedAt, runningJobs: 1 });
    await writeWorkerHeartbeat(db, { workerId: "w1", version: "abc", startedAt, runningJobs: 2 });
    const [w] = await listWorkers(db);
    expect(w).toMatchObject({ workerId: "w1", version: "abc", runningJobs: 2 });
    expect(w!.ageSeconds).toBeLessThan(5);
    await removeWorkerHeartbeat(db, "w1");
    expect(await listWorkers(db)).toEqual([]);
  });

  it("counts the queue and the last day's snapshot outcomes", async () => {
    const { db } = t.handle;
    await db.execute(sql`delete from jobs`);
    await db.execute(sql`
      insert into jobs (kind, payload, status, run_after, locked_at, finished_at, created_at) values
        ('repo_sync', '{}', 'queued', now() - interval '90 seconds', null, null, now() - interval '90 seconds'),
        ('repo_sync', '{}', 'queued', now() + interval '1 hour', null, null, now()),
        ('repo_sync', '{}', 'running', now(), now(), null, now()),
        ('cleanup', '{}', 'succeeded', now(), now() - interval '10 seconds', now(), now() - interval '12 seconds')`);
    expect(await queueDepth(db)).toEqual([{ kind: "repo_sync", ready: 1, delayed: 1, running: 1, oldestReadySeconds: expect.any(Number) }]);
    expect((await queueDepth(db))[0]!.oldestReadySeconds).toBeGreaterThanOrEqual(89);

    const durations = [...((await db.execute(sql`select * from v_job_durations_24h`)) as unknown as Array<Record<string, unknown>>)];
    expect(durations).toEqual([expect.objectContaining({ kind: "cleanup", status: "succeeded", jobs: 1, run_p50_s: 10, wait_p50_s: 2 })]);

    const [repo] = [...((await db.execute(sql`insert into repositories (owner, name) values ('ops', 'r') returning id`)) as unknown as Array<{ id: string }>)];
    await db.execute(sql`
      insert into snapshots (repository_id, commit_sha, engine_compat, status, error_code, finished_at) values
        (${repo!.id}, ${sha(1)}, 2, 'ready', null, now()),
        (${repo!.id}, ${sha(2)}, 2, 'ready', null, now()),
        (${repo!.id}, ${sha(3)}, 2, 'failed', 'REPO_TOO_LARGE', now()),
        (${repo!.id}, ${sha(4)}, 2, 'failed', 'REPO_TOO_LARGE', now() - interval '2 days')`);
    expect(await snapshotOutcomes24h(db)).toEqual([
      { status: "failed", errorCode: "REPO_TOO_LARGE", snapshots: 1 },
      { status: "ready", errorCode: null, snapshots: 2 },
    ]);
  });

  it("elects one leader per advisory lock, and hands over when it disconnects", async () => {
    const a = createDb({ url: t.url, mode: "direct", max: 1 });
    const b = createDb({ url: t.url, mode: "direct", max: 1 });
    try {
      expect(await tryAdvisoryLock(a.db, 4711)).toBe(true);
      expect(await tryAdvisoryLock(b.db, 4711)).toBe(false);
      await a.close();
      expect(await tryAdvisoryLock(b.db, 4711)).toBe(true);
    } finally {
      await a.close().catch(() => undefined);
      await b.close();
    }
  });
});

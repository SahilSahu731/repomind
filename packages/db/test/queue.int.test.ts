import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createDb } from "../src/client";
import {
  cancel,
  claim,
  complete,
  enqueue,
  fail,
  failNow,
  getJob,
  heartbeat,
  listen,
  queuePosition,
  release,
  requeueStale,
} from "../src/queue";
import { describeDb, useTestDatabase } from "./db";

/** RM-0404 exit criteria: the queue under concurrency, stale recovery, backoff, dedupe, priority. */

describeDb("job queue (Postgres)", () => {
  const t = useTestDatabase();
  const sync = () => ({ repositoryId: randomUUID() });
  const clear = () => t.handle.db.execute(sql`delete from jobs`);

  it("hands each of 1,000 jobs to exactly one of 4 concurrent claimers", async () => {
    await clear();
    const { db } = t.handle;
    await db.execute(sql`
      insert into jobs (kind, payload, priority)
      select 'repo_sync', jsonb_build_object('repositoryId', gen_random_uuid()), (g % 5)::smallint
      from generate_series(1, 1000) g`);

    const seen = new Map<string, string>();
    const workers = Array.from({ length: 4 }, (_, w) => {
      const handle = createDb({ url: t.url, mode: "direct", max: 2, applicationName: `claimer-${w}` });
      return (async () => {
        let n = 0;
        try {
          for (;;) {
            const job = await claim(handle.db, `w${w}`, ["repo_sync"]);
            if (!job) break;
            expect(seen.has(job.id), `job ${job.id} claimed twice`).toBe(false);
            seen.set(job.id, `w${w}`);
            expect(await complete(handle.db, job.id, `w${w}`)).toBe(true);
            n++;
          }
        } finally {
          await handle.close();
        }
        return n;
      })();
    });
    const counts = await Promise.all(workers);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(seen.size).toBe(1000);
    const [row] = [
      ...((await db.execute(sql`select count(*)::int as n from jobs where status = 'succeeded' and attempts = 1`)) as unknown as Array<{ n: number }>),
    ];
    expect(row!.n).toBe(1000);
  }, 120_000);

  it("claims by priority, then run_after, then age, and only the requested kinds", async () => {
    await clear();
    const { db } = t.handle;
    const low = await enqueue(db, { kind: "repo_sync", payload: sync(), priority: 10 });
    const high = await enqueue(db, { kind: "repo_sync", payload: sync(), priority: 100 });
    const later = await enqueue(db, {
      kind: "repo_sync",
      payload: sync(),
      priority: 100,
      runAfter: new Date(Date.now() + 60_000),
    });
    await enqueue(db, { kind: "cleanup", payload: { day: "2026-12-01" }, priority: 100 });

    expect(await queuePosition(db, high.id)).toBe(1);
    expect(await queuePosition(db, low.id)).toBe(2);
    expect((await claim(db, "w", ["repo_sync"]))!.id).toBe(high.id);
    expect((await claim(db, "w", ["repo_sync"]))!.id).toBe(low.id);
    expect(await claim(db, "w", ["repo_sync"])).toBeNull(); // `later` isn't due yet
    expect((await getJob(db, later.id))!.status).toBe("queued");
    expect(await claim(db, "w", [])).toBeNull();
  });

  it("deduplicates active jobs and raises the priority of the existing one", async () => {
    await clear();
    const { db } = t.handle;
    const payload = sync();
    const a = await enqueue(db, { kind: "repo_sync", payload, priority: 10 });
    const b = await enqueue(db, { kind: "repo_sync", payload, priority: 60 });
    const c = await enqueue(db, { kind: "repo_sync", payload, priority: 20 });
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
    expect(c.priority).toBe(60);

    // Once finished, the key is free again.
    const job = (await claim(db, "w", ["repo_sync"]))!;
    await complete(db, job.id, "w", { ok: true });
    expect((await getJob(db, job.id))!.result).toEqual({ ok: true });
    const d = await enqueue(db, { kind: "repo_sync", payload });
    expect(d.id).not.toBe(a.id);
  });

  it("rejects payloads that don't match the kind's schema", async () => {
    const { db } = t.handle;
    await expect(
      enqueue(db, { kind: "repo_sync", payload: { repositoryId: "not-a-uuid" } }),
    ).rejects.toThrow();
  });

  it("retries temporary failures with exponential backoff, then fails", async () => {
    await clear();
    const { db } = t.handle;
    const job = await enqueue(db, { kind: "repo_sync", payload: sync(), maxAttempts: 3 });
    const delays: number[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      await db.execute(sql`update jobs set run_after = now() where id = ${job.id}`);
      const claimed = (await claim(db, "w", ["repo_sync"]))!;
      expect(claimed.attempts).toBe(attempt);
      const status = await fail(db, job.id, "w", "GITHUB_UNAVAILABLE", "boom");
      const after = (await getJob(db, job.id))!;
      if (attempt < 3) {
        expect(status).toBe("queued");
        delays.push(Math.round((after.runAfter.getTime() - after.updatedAt.getTime()) / 1000));
      } else {
        expect(status).toBe("failed");
        expect(after.finishedAt).not.toBeNull();
        expect(after.errorCode).toBe("GITHUB_UNAVAILABLE");
      }
    }
    expect(delays).toEqual([30, 60]);
  });

  it("fails permanently at once with failNow", async () => {
    await clear();
    const { db } = t.handle;
    await enqueue(db, { kind: "repo_sync", payload: sync() });
    const job = (await claim(db, "w", ["repo_sync"]))!;
    expect(await failNow(db, job.id, "w", "REPO_TOO_LARGE", "too big")).toBe(true);
    expect((await getJob(db, job.id))!.status).toBe("failed");
  });

  it("requeues jobs whose worker stopped heartbeating, and fails them when out of attempts", async () => {
    await clear();
    const { db } = t.handle;
    const a = await enqueue(db, { kind: "repo_sync", payload: sync(), maxAttempts: 3 });
    const b = await enqueue(db, { kind: "repo_sync", payload: sync(), maxAttempts: 1 });
    await claim(db, "dead", ["repo_sync"]);
    await claim(db, "dead", ["repo_sync"]);
    expect(await requeueStale(db, 120)).toEqual({ requeued: 0, failed: 0 });
    await db.execute(sql`update jobs set heartbeat_at = now() - interval '5 minutes'`);
    expect(await requeueStale(db, 120)).toEqual({ requeued: 1, failed: 1 });
    expect((await getJob(db, a.id))!.status).toBe("queued");
    const lost = (await getJob(db, b.id))!;
    expect(lost.status).toBe("failed");
    expect(lost.errorCode).toBe("WORKER_LOST");
    // The old worker's lock is gone.
    expect(await heartbeat(db, a.id, "dead")).toBe(false);
    expect(await complete(db, a.id, "dead")).toBe(false);
  });

  it("records progress on heartbeat, releases without spending an attempt, and cancels", async () => {
    await clear();
    const { db } = t.handle;
    const job = await enqueue(db, { kind: "repo_sync", payload: sync() });
    await claim(db, "w", ["repo_sync"]);
    const progress = { step: "parsing" as const, done: 3, total: 10, startedAt: new Date().toISOString() };
    expect(await heartbeat(db, job.id, "w", progress)).toBe(true);
    expect((await getJob(db, job.id))!.progress).toEqual(progress);
    expect(await heartbeat(db, job.id, "w")).toBe(true);
    expect((await getJob(db, job.id))!.progress).toEqual(progress);

    expect(await release(db, job.id, "w")).toBe(true);
    const released = (await getJob(db, job.id))!;
    expect(released.status).toBe("queued");
    expect(released.attempts).toBe(0);

    expect(await cancel(db, job.id)).toBe(true);
    expect((await getJob(db, job.id))!.status).toBe("cancelled");
    expect(await cancel(db, job.id)).toBe(false);
  });

  it("notifies listeners when a job is enqueued", async () => {
    const listener = createDb({ url: t.url, mode: "direct", max: 1 });
    try {
      const kinds: string[] = [];
      const got = new Promise<void>((resolve) => {
        void listen(listener.sql, (kind) => {
          kinds.push(kind);
          resolve();
        });
      });
      await new Promise((r) => setTimeout(r, 100));
      await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
      await Promise.race([got, new Promise((_, reject) => setTimeout(() => reject(new Error("no NOTIFY")), 5000))]);
      expect(kinds).toContain("repo_sync");
    } finally {
      await listener.close();
    }
  });
});

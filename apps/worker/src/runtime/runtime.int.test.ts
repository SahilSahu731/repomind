import { setTimeout as sleep } from "node:timers/promises";
import { createDb, enqueue, getJob, PRIORITY, type JobKind } from "@repomind/db";
import { describeDb, useTestDatabase } from "@repomind/db/testing";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { silentLog } from "../../test/helpers";
import { JobError } from "./errors";
import { defaultTasks, isoWeek, startScheduler } from "./scheduler";
import { Worker, type Handlers } from "./worker";

/** RM-0501: slot limit, shutdown release, lock loss, failures, progress throttling, leader election. */

const until = async (check: () => Promise<boolean>, ms = 10_000) => {
  const t0 = Date.now();
  while (!(await check())) {
    if (Date.now() - t0 > ms) throw new Error("timed out waiting");
    await sleep(25);
  }
};

describeDb("worker runtime (Postgres)", () => {
  const t = useTestDatabase();
  const reset = () => t.handle.db.execute(sql`delete from jobs`);
  const sync = () => ({ repositoryId: crypto.randomUUID() });
  const statusCount = async (status: string) =>
    Number([...((await t.handle.db.execute(sql`select count(*)::int as n from jobs where status = ${status}`)) as unknown as Array<{ n: number }>)][0]!.n);
  const make = (handlers: Handlers, extra: Partial<ConstructorParameters<typeof Worker>[0]> = {}) =>
    new Worker({ db: t.handle.db, workerId: "w-test", concurrency: 2, handlers, log: silentLog, pollMs: 25, heartbeatMs: 50, progressMs: 100, ...extra });

  it("never runs more jobs at once than it has slots", async () => {
    await reset();
    for (let i = 0; i < 6; i++) await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
    let active = 0;
    let peak = 0;
    const worker = make({
      repo_sync: async () => {
        peak = Math.max(peak, ++active);
        await sleep(60);
        active--;
      },
    });
    await worker.start();
    await until(async () => (await statusCount("succeeded")) === 6);
    await worker.stop();
    expect(peak).toBe(2);
  });

  it("releases unfinished jobs at shutdown without spending an attempt", async () => {
    await reset();
    const job = await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
    let aborted = false;
    const worker = make(
      {
        repo_sync: (ctx) =>
          new Promise((_, reject) =>
            ctx.signal.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted"));
            }),
          ),
      },
      { shutdownGraceMs: 150 },
    );
    await worker.start();
    await until(async () => (await getJob(t.handle.db, job.id))!.status === "running");
    await worker.stop();
    const after = (await getJob(t.handle.db, job.id))!;
    expect(aborted).toBe(true);
    expect(after).toMatchObject({ status: "queued", attempts: 0, lockedBy: null });
  });

  it("stops a handler whose job was cancelled (lost lock)", async () => {
    await reset();
    const job = await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
    let sawAbort = false;
    const worker = make({
      repo_sync: async (ctx) => {
        await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve()));
        sawAbort = true;
      },
    });
    await worker.start();
    await until(async () => (await getJob(t.handle.db, job.id))!.status === "running");
    await t.handle.db.execute(sql`update jobs set status = 'cancelled', locked_by = null where id = ${job.id}`);
    await until(async () => sawAbort);
    await worker.stop();
    expect((await getJob(t.handle.db, job.id))!.status).toBe("cancelled");
  });

  it("fails permanent errors at once and retries temporary ones", async () => {
    await reset();
    const perm = await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
    const temp = await enqueue(t.handle.db, { kind: "cleanup", payload: { day: "2026-01-01" }, maxAttempts: 3 });
    const worker = make({
      repo_sync: async () => {
        throw new JobError("REPO_NOT_FOUND", "gone", { permanent: true });
      },
      cleanup: async () => {
        throw new JobError("UPSTREAM_UNAVAILABLE", "flaky", { retryAfterMs: 60_000 });
      },
    });
    await worker.start();
    await until(async () => (await getJob(t.handle.db, perm.id))!.status === "failed" && (await getJob(t.handle.db, temp.id))!.attempts === 1);
    await until(async () => (await getJob(t.handle.db, temp.id))!.status === "queued");
    await worker.stop();
    expect(await getJob(t.handle.db, perm.id)).toMatchObject({ status: "failed", errorCode: "REPO_NOT_FOUND", attempts: 1 });
    const retry = (await getJob(t.handle.db, temp.id))!;
    expect(retry).toMatchObject({ status: "queued", errorCode: "UPSTREAM_UNAVAILABLE" });
    expect(retry.runAfter.getTime() - Date.now()).toBeGreaterThan(50_000);
  });

  it("throttles progress writes and keeps the last one", async () => {
    await reset();
    const job = await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
    const seen: number[] = [];
    const worker = make({
      repo_sync: async (ctx) => {
        for (let i = 1; i <= 50; i++) {
          ctx.progress({ step: "parsing", done: i, total: 50 });
          await sleep(5);
          const p = (await getJob(t.handle.db, job.id))!.progress;
          if (p?.done && seen.at(-1) !== p.done) seen.push(p.done);
        }
      },
    });
    await worker.start();
    await until(async () => (await getJob(t.handle.db, job.id))!.status === "succeeded");
    await worker.stop();
    expect((await getJob(t.handle.db, job.id))!.progress).toMatchObject({ step: "parsing", done: 50, total: 50 });
    // ~400 ms of work at one write per 100 ms: a handful of writes, never one per update, always increasing.
    expect(seen.length).toBeLessThan(15);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });

  it("wakes on NOTIFY instead of waiting for the poll", async () => {
    await reset();
    const listener = createDb({ url: t.url, mode: "direct", max: 1 });
    const { listen } = await import("@repomind/db");
    let ran = 0;
    const worker = make({ repo_sync: async () => void ran++ }, { pollMs: 60_000, subscribe: (cb: (k: JobKind) => void) => listen(listener.sql, cb) });
    try {
      await worker.start();
      await sleep(100);
      const t0 = Date.now();
      await enqueue(t.handle.db, { kind: "repo_sync", payload: sync() });
      await until(async () => ran === 1, 5_000);
      expect(Date.now() - t0).toBeLessThan(5_000);
    } finally {
      await worker.stop();
      await listener.close();
    }
  });

  it("elects exactly one scheduler leader, which enqueues daily and weekly jobs once", async () => {
    await reset();
    const monday = new Date("2026-11-30T05:00:00Z");
    const a = startScheduler({ db: t.handle.db, url: t.url, enabled: true, tasks: defaultTasks(t.handle.db), log: silentLog, tickMs: 30, now: () => monday });
    const b = startScheduler({ db: t.handle.db, url: t.url, enabled: true, tasks: defaultTasks(t.handle.db), log: silentLog, tickMs: 30, now: () => monday });
    try {
      await until(async () => a.isLeader() || b.isLeader());
      await sleep(150);
      expect([a.isLeader(), b.isLeader()].filter(Boolean)).toHaveLength(1);
      const kinds = [...((await t.handle.db.execute(sql`select kind, dedupe_key from jobs order by kind`)) as unknown as Array<{ kind: string; dedupe_key: string }>)];
      expect(kinds).toEqual([
        { kind: "cleanup", dedupe_key: "cleanup:2026-11-30" },
        { kind: "featured_refresh", dedupe_key: `featured:${isoWeek(monday)}` },
      ]);
      // The leader goes away; the other takes over.
      const [leader, other] = a.isLeader() ? [a, b] : [b, a];
      await leader.stop();
      await until(async () => other.isLeader());
    } finally {
      await a.stop();
      await b.stop();
    }
    expect(isoWeek(monday)).toBe("2026-W49");
    expect(PRIORITY.FEATURED).toBe(20);
  });
});

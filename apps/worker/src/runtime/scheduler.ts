import { createDb, enqueueOnce, PRIORITY, requeueStale, tryAdvisoryLock, type Db, type DbHandle } from "@repomind/db";
import type { Logger } from "pino";

/**
 * Periodic work (08 §9, RM-0501). Every worker requeues stale jobs every 30 s; one leader, chosen
 * with `pg_try_advisory_lock` on its own session, enqueues the daily and weekly jobs.
 */

export const SCHEDULER_LOCK_KEY = 72_616_001;

export interface ScheduledTask {
  name: string;
  /** Called every tick on the leader; enqueue with keys that make repeats no-ops. */
  run(now: Date): Promise<void>;
}

/** ISO 8601 week, e.g. 2026-W49. */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The default schedule: cleanup daily after 04:00 UTC, featured refresh Mondays after 03:00 UTC. */
export function defaultTasks(db: Db): ScheduledTask[] {
  return [
    {
      name: "cleanup",
      async run(now) {
        if (now.getUTCHours() < 4) return;
        await enqueueOnce(db, { kind: "cleanup", payload: { day: now.toISOString().slice(0, 10) }, priority: PRIORITY.MAINTENANCE });
      },
    },
    {
      name: "featured_refresh",
      async run(now) {
        const monday = now.getUTCDay() === 1;
        if (!monday || now.getUTCHours() < 3) return;
        await enqueueOnce(db, { kind: "featured_refresh", payload: { week: isoWeek(now) }, priority: PRIORITY.FEATURED });
      },
    },
  ];
}

export interface Scheduler {
  isLeader(): boolean;
  stop(): Promise<void>;
}

export function startScheduler(input: {
  db: Db;
  /** For the leader lock: a dedicated session (the lock lives as long as the connection). */
  url?: string;
  lockDb?: DbHandle;
  enabled: boolean;
  tasks: ScheduledTask[];
  log: Logger;
  tickMs?: number;
  staleMs?: number;
  now?: () => Date;
}): Scheduler {
  const log = input.log.child({ component: "scheduler" });
  let leader = false;
  let stopped = false;
  const lock = input.lockDb ?? (input.url ? createDb({ url: input.url, mode: "direct", max: 1, applicationName: "repomind-scheduler" }) : null);

  const stale = setInterval(() => {
    requeueStale(input.db, 120)
      .then((r) => {
        if (r.requeued || r.failed) log.warn(r, "requeued stale jobs");
      })
      .catch((error: unknown) => log.warn({ err: error }, "requeueStale failed"));
  }, input.staleMs ?? 30_000);

  const tick = async () => {
    if (stopped || !input.enabled || !lock) return;
    try {
      if (!leader) {
        leader = await tryAdvisoryLock(lock.db, SCHEDULER_LOCK_KEY);
        if (leader) log.info("became scheduler leader");
      }
      if (!leader) return;
      const now = input.now?.() ?? new Date();
      for (const task of input.tasks) {
        try {
          await task.run(now);
        } catch (error) {
          log.error({ err: error, task: task.name }, "scheduled task failed");
        }
      }
    } catch (error) {
      // The lock connection broke: the lock is gone with it.
      if (leader) log.warn({ err: error }, "lost scheduler leadership");
      leader = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), input.tickMs ?? 60_000);

  return {
    isLeader: () => leader,
    async stop() {
      stopped = true;
      clearInterval(stale);
      clearInterval(timer);
      if (!input.lockDb) await lock?.close();
      leader = false;
    },
  };
}

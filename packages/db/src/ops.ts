import { sql } from "drizzle-orm";
import type { Executor } from "./client";
import { workerHeartbeats } from "./schema/jobs";

/** Worker liveness and queue statistics (RM-0501, RM-0510). */

export async function writeWorkerHeartbeat(
  db: Executor,
  input: { workerId: string; version: string; startedAt: Date; runningJobs: number },
): Promise<void> {
  await db
    .insert(workerHeartbeats)
    .values({ ...input, lastSeenAt: new Date() })
    .onConflictDoUpdate({
      target: workerHeartbeats.workerId,
      set: { version: input.version, startedAt: input.startedAt, runningJobs: input.runningJobs, lastSeenAt: new Date() },
    });
}

export async function removeWorkerHeartbeat(db: Executor, workerId: string): Promise<void> {
  await db.execute(sql`delete from worker_heartbeats where worker_id = ${workerId}`);
}

export interface WorkerStatus {
  workerId: string;
  version: string;
  runningJobs: number;
  ageSeconds: number;
}

const rows = async <T>(db: Executor, query: ReturnType<typeof sql>): Promise<T[]> =>
  [...((await db.execute(query)) as unknown as Iterable<T>)];

/** Workers seen in the last hour, freshest first. */
export async function listWorkers(db: Executor): Promise<WorkerStatus[]> {
  const out = await rows<{ worker_id: string; version: string; running_jobs: number; age: number }>(
    db,
    sql`select worker_id, version, running_jobs, extract(epoch from now() - last_seen_at)::int as age
        from worker_heartbeats where last_seen_at > now() - interval '1 hour' order by last_seen_at desc`,
  );
  return out.map((r) => ({ workerId: r.worker_id, version: r.version, runningJobs: Number(r.running_jobs), ageSeconds: Number(r.age) }));
}

export interface QueueDepth {
  kind: string;
  ready: number;
  delayed: number;
  running: number;
  oldestReadySeconds: number;
}

export async function queueDepth(db: Executor): Promise<QueueDepth[]> {
  const out = await rows<{ kind: string; ready: number; delayed: number; running: number; oldest_ready_seconds: number }>(
    db,
    sql`select * from v_queue_depth order by kind`,
  );
  return out.map((r) => ({
    kind: r.kind,
    ready: Number(r.ready),
    delayed: Number(r.delayed),
    running: Number(r.running),
    oldestReadySeconds: Number(r.oldest_ready_seconds),
  }));
}

export interface SnapshotOutcome {
  status: string;
  errorCode: string | null;
  snapshots: number;
}

export async function snapshotOutcomes24h(db: Executor): Promise<SnapshotOutcome[]> {
  const out = await rows<{ status: string; error_code: string; snapshots: number }>(
    db,
    sql`select * from v_snapshot_outcomes_24h order by status, error_code`,
  );
  return out.map((r) => ({ status: r.status, errorCode: r.error_code || null, snapshots: Number(r.snapshots) }));
}

/**
 * Advisory-lock leadership (05 §7.1): true if this session now holds `key`. Session-scoped, so use
 * a dedicated direct connection; the lock is released when that connection closes.
 */
export async function tryAdvisoryLock(db: Executor, key: number): Promise<boolean> {
  const [row] = await rows<{ ok: boolean }>(db, sql`select pg_try_advisory_lock(${key}) as ok`);
  return Boolean(row?.ok);
}

/** Age in seconds of the oldest runnable queued job at or above `minPriority` (0 when none). */
export async function oldestQueuedSeconds(db: Executor, minPriority = 0): Promise<number> {
  const [row] = await rows<{ s: number }>(
    db,
    sql`select coalesce(extract(epoch from now() - min(run_after)), 0)::int as s
        from jobs where status = 'queued' and run_after <= now() and priority >= ${minPriority}`,
  );
  return Number(row?.s ?? 0);
}

/**
 * Share of snapshots that failed in the last `minutes`, not counting the expected permanent
 * outcomes (too large, unsupported, empty, blocked), for the failure-rate alert (08 §5).
 */
export async function snapshotFailureRate(db: Executor, minutes = 60): Promise<{ finished: number; failed: number; rate: number }> {
  const [row] = await rows<{ finished: number; failed: number }>(
    db,
    sql`select count(*)::int as finished,
               count(*) filter (where status = 'failed')::int as failed
        from snapshots
        where finished_at > now() - (${minutes} * interval '1 minute')
          and coalesce(error_code, '') not in ('REPO_TOO_LARGE', 'LANGUAGE_UNSUPPORTED', 'REPO_EMPTY', 'REPO_BLOCKED')`,
  );
  const finished = Number(row?.finished ?? 0);
  const failed = Number(row?.failed ?? 0);
  return { finished, failed, rate: finished === 0 ? 0 : failed / finished };
}

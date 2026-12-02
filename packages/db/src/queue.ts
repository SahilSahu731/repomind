import { sql } from "drizzle-orm";
import type postgres from "postgres";
import type { Executor } from "./client";
import { JOB_KIND_SPECS, jobPayloadSchemas, type JobPayload } from "./jobKinds";
import type { JobKind, JobProgress, JobStatus } from "./schema/jobs";

/**
 * The Postgres job queue (05 §6, ADR-006): dedupe-aware enqueue, `FOR UPDATE SKIP LOCKED`
 * claims, heartbeats, retries with backoff, and stale-job recovery. The SQL follows 05 §6.1.
 */

export interface Job<K extends JobKind = JobKind> {
  id: string;
  kind: K;
  status: JobStatus;
  priority: number;
  payload: JobPayload<K>;
  dedupeKey: string | null;
  attempts: number;
  maxAttempts: number;
  runAfter: Date;
  lockedBy: string | null;
  lockedAt: Date | null;
  heartbeatAt: Date | null;
  progress: JobProgress | null;
  result: unknown;
  errorCode: string | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
}

type Row = Record<string, unknown>;

const date = (v: unknown): Date | null => (v == null ? null : v instanceof Date ? v : new Date(String(v)));
const json = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);

export function toJob(row: Row): Job {
  return {
    id: String(row.id),
    kind: row.kind as JobKind,
    status: row.status as JobStatus,
    priority: Number(row.priority),
    payload: json(row.payload) as Job["payload"],
    dedupeKey: (row.dedupe_key as string | null) ?? null,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    runAfter: date(row.run_after)!,
    lockedBy: (row.locked_by as string | null) ?? null,
    lockedAt: date(row.locked_at),
    heartbeatAt: date(row.heartbeat_at),
    progress: (json(row.progress) as JobProgress | null) ?? null,
    result: json(row.result) ?? null,
    errorCode: (row.error_code as string | null) ?? null,
    lastError: (row.last_error as string | null) ?? null,
    createdAt: date(row.created_at)!,
    updatedAt: date(row.updated_at)!,
    finishedAt: date(row.finished_at),
  };
}

const rows = async (db: Executor, query: ReturnType<typeof sql>): Promise<Row[]> =>
  [...((await db.execute(query)) as unknown as Iterable<Row>)];

/** Longest error text we store; messages are for operators, codes are for users. */
const MAX_ERROR = 2000;
const clip = (s: string): string => (s.length > MAX_ERROR ? `${s.slice(0, MAX_ERROR)}…` : s);

export interface EnqueueInput<K extends JobKind> {
  kind: K;
  payload: JobPayload<K>;
  /** 05 §6.3; defaults to 0. */
  priority?: number;
  /** Defaults to the kind's key from 05 §6.2. `null` disables dedupe. */
  dedupeKey?: string | null;
  runAfter?: Date;
  maxAttempts?: number;
}

/**
 * Inserts a job, or returns the active (queued or running) job with the same dedupe key, raising
 * its priority if this request is more urgent. Then wakes workers with NOTIFY (delivered on commit).
 */
export async function enqueue<K extends JobKind>(db: Executor, input: EnqueueInput<K>): Promise<Job<K>> {
  const payload = jobPayloadSchemas[input.kind].parse(input.payload) as JobPayload<K>;
  const spec = JOB_KIND_SPECS[input.kind];
  const dedupeKey = input.dedupeKey === undefined ? spec.dedupeKey(payload) : input.dedupeKey;
  const [row] = await rows(
    db,
    sql`insert into jobs (kind, priority, payload, dedupe_key, run_after, max_attempts)
        values (${input.kind}, ${input.priority ?? 0}, ${JSON.stringify(payload)}::jsonb, ${dedupeKey},
                coalesce(${input.runAfter?.toISOString() ?? null}::timestamptz, now()), ${input.maxAttempts ?? spec.maxAttempts})
        on conflict (dedupe_key) where status in ('queued', 'running')
        do update set priority = greatest(jobs.priority, excluded.priority)
        returning *`,
  );
  await db.execute(sql`select pg_notify('jobs', ${input.kind})`);
  return toJob(row!) as Job<K>;
}

/**
 * Enqueues a job unless one with this dedupe key exists in *any* status (the scheduler's "once per
 * day/week" jobs). Returns null when it already exists.
 */
export async function enqueueOnce<K extends JobKind>(
  db: Executor,
  input: EnqueueInput<K> & { dedupeKey?: string },
): Promise<Job<K> | null> {
  const spec = JOB_KIND_SPECS[input.kind];
  const payload = jobPayloadSchemas[input.kind].parse(input.payload) as JobPayload<K>;
  const key = input.dedupeKey ?? spec.dedupeKey(payload);
  const [exists] = await rows(db, sql`select 1 from jobs where dedupe_key = ${key} limit 1`);
  if (exists) return null;
  return enqueue(db, { ...input, payload, dedupeKey: key });
}

/** Claims the most urgent runnable job of the given kinds, or returns null. Never blocks on locked rows. */
export async function claim(db: Executor, workerId: string, kinds: readonly JobKind[]): Promise<Job | null> {
  if (kinds.length === 0) return null;
  const [row] = await rows(
    db,
    sql`with next as (
          select id from jobs
          where status = 'queued' and run_after <= now() and kind = any(string_to_array(${kinds.join(",")}, ','))
          order by priority desc, run_after, created_at
          for update skip locked
          limit 1
        )
        update jobs j set status = 'running', locked_by = ${workerId}, locked_at = now(), heartbeat_at = now(),
                          attempts = j.attempts + 1
        from next where j.id = next.id
        returning j.*`,
  );
  return row ? toJob(row) : null;
}

/** Keeps a running job alive (every 10 s) and optionally records progress. False means the lock was lost. */
export async function heartbeat(db: Executor, id: string, workerId: string, progress?: JobProgress): Promise<boolean> {
  const out = await rows(
    db,
    sql`update jobs set heartbeat_at = now(), progress = coalesce(${progress ? JSON.stringify(progress) : null}::jsonb, progress)
        where id = ${id} and locked_by = ${workerId} and status = 'running'
        returning id`,
  );
  return out.length === 1;
}

export async function complete(db: Executor, id: string, workerId: string, result?: unknown): Promise<boolean> {
  const out = await rows(
    db,
    sql`update jobs set status = 'succeeded', result = ${result === undefined ? null : JSON.stringify(result)}::jsonb,
                        finished_at = now(), locked_by = null
        where id = ${id} and locked_by = ${workerId} and status = 'running'
        returning id`,
  );
  return out.length === 1;
}

/**
 * A temporary failure: requeue with backoff 30 s × 2^(attempts − 1) (or `retryAfterMs`, e.g. from
 * GitHub's rate limit) while attempts remain, otherwise fail. Returns the job's new status, or null if the lock was lost.
 */
export async function fail(
  db: Executor,
  id: string,
  workerId: string,
  code: string,
  message: string,
  options: { retryAfterMs?: number } = {},
): Promise<"queued" | "failed" | null> {
  const wait = options.retryAfterMs === undefined ? null : Math.max(0, Math.round(options.retryAfterMs));
  const [row] = await rows(
    db,
    sql`update jobs set
          status      = case when attempts < max_attempts then 'queued' else 'failed' end,
          run_after   = now() + coalesce(${wait}::int * interval '1 millisecond',
                                         interval '30 seconds' * power(2, attempts - 1)),
          error_code  = ${code}, last_error = ${clip(message)}, locked_by = null,
          finished_at = case when attempts < max_attempts then null else now() end
        where id = ${id} and locked_by = ${workerId} and status = 'running'
        returning status`,
  );
  return row ? (row.status as "queued" | "failed") : null;
}

/** A permanent failure: fail at once, whatever the attempts. */
export async function failNow(db: Executor, id: string, workerId: string, code: string, message: string): Promise<boolean> {
  const out = await rows(
    db,
    sql`update jobs set status = 'failed', error_code = ${code}, last_error = ${clip(message)},
                        locked_by = null, finished_at = now()
        where id = ${id} and locked_by = ${workerId} and status = 'running'
        returning id`,
  );
  return out.length === 1;
}

/** Cancels a queued or running job. A running worker notices when its next heartbeat fails. */
export async function cancel(db: Executor, id: string): Promise<boolean> {
  const out = await rows(
    db,
    sql`update jobs set status = 'cancelled', locked_by = null, finished_at = now()
        where id = ${id} and status in ('queued', 'running')
        returning id`,
  );
  return out.length === 1;
}

/** Gives a running job back to the queue on shutdown (05 §7.1); the attempt doesn't count. */
export async function release(db: Executor, id: string, workerId: string): Promise<boolean> {
  const out = await rows(
    db,
    sql`update jobs set status = 'queued', locked_by = null, heartbeat_at = null,
                        attempts = greatest(attempts - 1, 0)
        where id = ${id} and locked_by = ${workerId} and status = 'running'
        returning id`,
  );
  return out.length === 1;
}

/** Puts running jobs without a heartbeat for `staleSeconds` back in the queue, or fails them if out of attempts. */
export async function requeueStale(db: Executor, staleSeconds = 120): Promise<{ requeued: number; failed: number }> {
  const out = await rows(
    db,
    sql`update jobs set
          status = case when attempts < max_attempts then 'queued' else 'failed' end,
          error_code = case when attempts < max_attempts then error_code else 'WORKER_LOST' end,
          locked_by = null,
          finished_at = case when attempts < max_attempts then null else now() end
        where status = 'running' and heartbeat_at < now() - (${staleSeconds} * interval '1 second')
        returning status`,
  );
  return {
    requeued: out.filter((r) => r.status === "queued").length,
    failed: out.filter((r) => r.status === "failed").length,
  };
}

export async function getJob(db: Executor, id: string): Promise<Job | null> {
  const [row] = await rows(db, sql`select * from jobs where id = ${id}`);
  return row ? toJob(row) : null;
}

/** The queued or running job with this dedupe key, if any (e.g. `snapshot:{id}`). */
export async function getActiveJobByDedupeKey(db: Executor, dedupeKey: string): Promise<Job | null> {
  const [row] = await rows(
    db,
    sql`select * from jobs where dedupe_key = ${dedupeKey} and status in ('queued', 'running') order by created_at desc limit 1`,
  );
  return row ? toJob(row) : null;
}

/**
 * Approximate place in line for a queued job (JobView.queuePosition, 05 §9.3): 1 means next.
 * Null when the job isn't queued.
 */
export async function queuePosition(db: Executor, id: string): Promise<number | null> {
  const [row] = await rows(
    db,
    sql`select (select count(*) from jobs o
                where o.status = 'queued' and o.id <> me.id and o.kind = me.kind
                  and o.run_after <= greatest(now(), me.run_after)
                  and (o.priority > me.priority
                       or (o.priority = me.priority and (o.run_after, o.created_at) < (me.run_after, me.created_at))))::int
           + 1 as position
        from jobs me where me.id = ${id} and me.status = 'queued'`,
  );
  return row ? Number(row.position) : null;
}

/**
 * Calls `onNotify` with the job kind whenever a job is enqueued. Needs a direct (session)
 * connection: LISTEN doesn't work through the transaction pooler. Returns an unsubscribe function.
 */
export async function listen(client: postgres.Sql, onNotify: (kind: JobKind) => void): Promise<() => Promise<void>> {
  const { unlisten } = await client.listen("jobs", (payload) => onNotify(payload as JobKind));
  return unlisten;
}

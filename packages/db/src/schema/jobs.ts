import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** The Postgres job queue (05 §5–6, ADR-006, RM-0402). */

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const JOB_KINDS = [
  "snapshot",
  "pr_review",
  "repo_sync",
  "featured_refresh",
  "cleanup",
  "installation_purge",
  "user_purge",
  "digest",
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** `jobs.progress` (05 §9.3 JobView.progress). */
export interface JobProgress {
  step: "queued" | "downloading" | "extracting" | "discovering" | "parsing" | "resolving" | "building" | "uploading";
  done?: number;
  total?: number;
  startedAt: string;
}

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: JOB_KINDS }).notNull(),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("queued"),
    priority: smallint("priority").notNull().default(0),
    payload: jsonb("payload").notNull(),
    dedupeKey: text("dedupe_key"),
    attempts: smallint("attempts").notNull().default(0),
    maxAttempts: smallint("max_attempts").notNull().default(3),
    runAfter: ts("run_after").notNull().defaultNow(),
    lockedBy: text("locked_by"),
    lockedAt: ts("locked_at"),
    heartbeatAt: ts("heartbeat_at"),
    progress: jsonb("progress").$type<JobProgress>(),
    result: jsonb("result"),
    errorCode: text("error_code"),
    lastError: text("last_error"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    check(
      "jobs_kind_check",
      sql`${t.kind} in ('snapshot', 'pr_review', 'repo_sync', 'featured_refresh', 'cleanup', 'installation_purge', 'user_purge', 'digest')`,
    ),
    check("jobs_status_check", sql`${t.status} in ('queued', 'running', 'succeeded', 'failed', 'cancelled')`),
    uniqueIndex("jobs_dedupe_active_key")
      .on(t.dedupeKey)
      .where(sql`${t.status} in ('queued', 'running')`),
    index("jobs_claim_idx")
      .on(t.priority.desc().nullsFirst(), t.runAfter, t.createdAt)
      .where(sql`${t.status} = 'queued'`),
    index("jobs_running_heartbeat_idx")
      .on(t.heartbeatAt)
      .where(sql`${t.status} = 'running'`),
    index("jobs_finished_idx")
      .on(t.finishedAt)
      .where(sql`${t.status} in ('succeeded', 'failed', 'cancelled')`),
  ],
);

/** One row per worker process, refreshed every 10 s (05 §7.1, RM-0501). */
export const workerHeartbeats = pgTable("worker_heartbeats", {
  workerId: text("worker_id").primaryKey(),
  version: text("version").notNull(),
  startedAt: ts("started_at").notNull(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  runningJobs: smallint("running_jobs").notNull().default(0),
});

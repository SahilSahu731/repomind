import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db, Executor, Tx } from "./client";
import { isErrorCode, PERMANENT_FAILURE_COOLDOWN_MS, PERMANENT_SNAPSHOT_ERRORS } from "./errorCodes";
import { PRIORITY, type SnapshotReason } from "./jobKinds";
import { enqueue, type Job } from "./queue";
import { repositories, snapshots, type SnapshotStats } from "./schema/core";

/** Snapshots: one analysis of one repository at one commit with one engine compat (04 §3.2, RM-0404). */

export type Snapshot = typeof snapshots.$inferSelect;

export async function getSnapshot(db: Executor, repositoryId: string, commitSha: string, compat: number): Promise<Snapshot | null> {
  const [row] = await db
    .select()
    .from(snapshots)
    .where(
      and(eq(snapshots.repositoryId, repositoryId), eq(snapshots.commitSha, commitSha), eq(snapshots.engineCompat, compat)),
    )
    .limit(1);
  return row ?? null;
}

export async function getSnapshotById(db: Executor, id: string): Promise<Snapshot | null> {
  const [row] = await db.select().from(snapshots).where(eq(snapshots.id, id)).limit(1);
  return row ?? null;
}

/** The newest ready snapshot at any commit and compat, for stale-while-revalidate (04 §3.2). */
export async function getLatestReadySnapshot(db: Executor, repositoryId: string): Promise<Snapshot | null> {
  const [pointed] = await db
    .select({ snapshot: snapshots })
    .from(repositories)
    .innerJoin(snapshots, eq(snapshots.id, repositories.latestSnapshotId))
    .where(and(eq(repositories.id, repositoryId), eq(snapshots.status, "ready")))
    .limit(1);
  if (pointed) return pointed.snapshot;
  const [row] = await db
    .select()
    .from(snapshots)
    .where(and(eq(snapshots.repositoryId, repositoryId), eq(snapshots.status, "ready")))
    .orderBy(desc(snapshots.finishedAt))
    .limit(1);
  return row ?? null;
}

export interface EnsureSnapshotInput {
  repositoryId: string;
  commitSha: string;
  compat: number;
  /** 05 §6.3. Defaults to INTERACTIVE (someone is waiting). */
  priority?: number;
  reason: SnapshotReason;
  installationId?: number;
  requestedByUserId?: string;
  now?: Date;
}

export type EnsureSnapshotResult =
  | { state: "ready"; snapshot: Snapshot; created: false }
  | { state: "pending"; snapshot: Snapshot; job: Job<"snapshot">; created: boolean }
  /** A permanent failure (too large, unsupported, empty) inside its 7-day cool-down. */
  | { state: "failed"; snapshot: Snapshot; created: false };

const isTx = (db: Executor): db is Tx => typeof (db as Tx).rollback === "function";

/**
 * The single entry point for "make sure this commit gets analyzed" (04 §3.2 steps 2–5): returns the
 * ready snapshot, the pending one with its (deduplicated) job, or a permanent failure; otherwise
 * inserts the snapshot and its job together. Concurrent calls for one commit share one row and one job.
 */
export async function ensureSnapshotRow(db: Db | Tx, input: EnsureSnapshotInput): Promise<EnsureSnapshotResult> {
  const run = async (tx: Tx): Promise<EnsureSnapshotResult> => {
    const [inserted] = await tx
      .insert(snapshots)
      .values({ repositoryId: input.repositoryId, commitSha: input.commitSha, engineCompat: input.compat })
      .onConflictDoNothing({ target: [snapshots.repositoryId, snapshots.commitSha, snapshots.engineCompat] })
      .returning();
    let snapshot =
      inserted ??
      (
        await tx
          .select()
          .from(snapshots)
          .where(
            and(
              eq(snapshots.repositoryId, input.repositoryId),
              eq(snapshots.commitSha, input.commitSha),
              eq(snapshots.engineCompat, input.compat),
            ),
          )
          .for("update")
      )[0]!;

    if (snapshot.status === "ready") return { state: "ready", snapshot, created: false };
    if (snapshot.status === "failed") {
      const now = (input.now ?? new Date()).getTime();
      const permanent = isErrorCode(snapshot.errorCode) && PERMANENT_SNAPSHOT_ERRORS.has(snapshot.errorCode);
      const finished = snapshot.finishedAt?.getTime() ?? 0;
      if (permanent && now - finished < PERMANENT_FAILURE_COOLDOWN_MS)
        return { state: "failed", snapshot, created: false };
      // A temporary failure, or a permanent one past its cool-down: try again.
      const [reset] = await tx
        .update(snapshots)
        .set({ status: "queued", errorCode: null, errorMessage: null, startedAt: null, finishedAt: null })
        .where(eq(snapshots.id, snapshot.id))
        .returning();
      snapshot = reset!;
    }

    const job = await enqueue(tx, {
      kind: "snapshot",
      priority: input.priority ?? PRIORITY.INTERACTIVE,
      payload: {
        repositoryId: input.repositoryId,
        snapshotId: snapshot.id,
        commitSha: input.commitSha,
        reason: input.reason,
        ...(input.installationId !== undefined ? { installationId: input.installationId } : {}),
        ...(input.requestedByUserId !== undefined ? { requestedByUserId: input.requestedByUserId } : {}),
      },
    });
    return { state: "pending", snapshot, job, created: Boolean(inserted) };
  };
  return isTx(db) ? run(db) : db.transaction(run);
}

/** Step 1 of the snapshot job (05 §7.2). Returns "ready" when there is nothing to do (idempotent re-run). */
export async function markSnapshotRunning(db: Executor, id: string): Promise<"running" | "ready" | "missing"> {
  const [row] = await db
    .update(snapshots)
    .set({ status: "running", startedAt: new Date(), errorCode: null, errorMessage: null })
    .where(and(eq(snapshots.id, id), inArray(snapshots.status, ["queued", "running", "failed"])))
    .returning({ id: snapshots.id });
  if (row) return "running";
  const existing = await getSnapshotById(db, id);
  return existing ? "ready" : "missing";
}

export interface SnapshotArtifact {
  stats: SnapshotStats;
  artifactKey: string;
  artifactBytes: number;
  artifactSha256: string;
  engineVersion: string;
  commitDate?: Date | null;
}

/** Marks a snapshot ready. Call only after the artifact is fully uploaded (04 §6 rule 4). */
export async function markSnapshotReady(db: Executor, id: string, artifact: SnapshotArtifact): Promise<Snapshot | null> {
  const [row] = await db
    .update(snapshots)
    .set({
      status: "ready",
      stats: artifact.stats,
      artifactKey: artifact.artifactKey,
      artifactBytes: artifact.artifactBytes,
      artifactSha256: artifact.artifactSha256,
      engineVersion: artifact.engineVersion,
      commitDate: artifact.commitDate ?? null,
      errorCode: null,
      errorMessage: null,
      finishedAt: new Date(),
    })
    .where(eq(snapshots.id, id))
    .returning();
  return row ?? null;
}

export async function markSnapshotFailed(db: Executor, id: string, code: string, message: string): Promise<void> {
  await db
    .update(snapshots)
    .set({ status: "failed", errorCode: code, errorMessage: message.slice(0, 500), finishedAt: new Date() })
    .where(and(eq(snapshots.id, id), sql`${snapshots.status} <> 'ready'`));
}

/** Requeues a failed snapshot whose job will retry (temporary errors keep the snapshot visible as pending). */
export async function markSnapshotQueued(db: Executor, id: string): Promise<void> {
  await db
    .update(snapshots)
    .set({ status: "queued" })
    .where(and(eq(snapshots.id, id), sql`${snapshots.status} <> 'ready'`));
}

/**
 * Points the repository at this snapshot if that moves it forward (04 §6 rule 5): when there is no
 * current one, when it is the repository's head commit, when it is the same commit at an equal or
 * newer engine compat, or when its commit is newer by date. Returns whether it moved.
 */
export async function setLatestSnapshot(db: Executor, repositoryId: string, snapshotId: string): Promise<boolean> {
  const result = (await db.execute(sql`
    with s as (
      select * from snapshots where id = ${snapshotId} and repository_id = ${repositoryId} and status = 'ready'
    ), cur as (
      select c.* from repositories r join snapshots c on c.id = r.latest_snapshot_id
      where r.id = ${repositoryId} and c.status = 'ready'
    )
    update repositories r set latest_snapshot_id = s.id
    from s
    where r.id = ${repositoryId}
      and r.latest_snapshot_id is distinct from s.id
      and (
        not exists (select 1 from cur)
        or (s.commit_sha = r.head_sha and s.engine_compat >= coalesce((select engine_compat from cur), 0))
        or exists (select 1 from cur where cur.commit_sha = s.commit_sha and s.engine_compat >= cur.engine_compat)
        or exists (select 1 from cur where cur.commit_sha <> s.commit_sha and cur.commit_sha is distinct from r.head_sha
                   and s.commit_date is not null and cur.commit_date is not null and s.commit_date > cur.commit_date)
      )
    returning r.id`)) as unknown as unknown[];
  return [...result].length > 0;
}

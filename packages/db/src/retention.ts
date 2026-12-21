import { sql } from "drizzle-orm";
import type { Executor } from "./client";

/** Retention (05 §5.1, RM-0508). Artifacts are deleted before their rows, so re-runs are safe. */

export const KEEP_READY_SNAPSHOTS = 5;
export const FAILED_SNAPSHOT_DAYS = 30;
export const FINISHED_JOB_DAYS = 30;
export const WEBHOOK_DELIVERY_DAYS = 30;
export const AUDIT_LOG_DAYS = 365;

export interface ExpiredSnapshot {
  id: string;
  artifactKey: string | null;
  isPrivate: boolean;
}

const rows = async <T>(db: Executor, query: ReturnType<typeof sql>): Promise<T[]> =>
  [...((await db.execute(query)) as unknown as Iterable<T>)];

/**
 * Snapshots past retention: ready ones beyond the newest 5 per repository (never pinned ones, never
 * the repository's latest), and failed ones finished more than 30 days ago.
 */
export async function listExpiredSnapshots(db: Executor, limit = 500): Promise<ExpiredSnapshot[]> {
  const out = await rows<{ id: string; artifact_key: string | null; is_private: boolean }>(
    db,
    sql`with ranked as (
          select s.id, s.artifact_key, s.status, s.pinned, s.finished_at, r.is_private, r.latest_snapshot_id,
                 row_number() over (partition by s.repository_id, (s.status = 'ready')
                                    order by s.finished_at desc nulls last, s.created_at desc) as rn
          from snapshots s join repositories r on r.id = s.repository_id
          where s.status in ('ready', 'failed')
        )
        select id, artifact_key, is_private from ranked
        where (latest_snapshot_id is distinct from id)
          and (
            (status = 'ready' and not pinned and rn > ${KEEP_READY_SNAPSHOTS})
            or (status = 'failed' and finished_at < now() - (${FAILED_SNAPSHOT_DAYS} * interval '1 day'))
          )
        order by id
        limit ${limit}`,
  );
  return out.map((r) => ({ id: r.id, artifactKey: r.artifact_key, isPrivate: Boolean(r.is_private) }));
}

export async function deleteSnapshotRows(db: Executor, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const out = await rows<{ id: string }>(
    db,
    sql`delete from snapshots where id = any(string_to_array(${ids.join(",")}, ',')::uuid[]) returning id`,
  );
  return out.length;
}

/** Deletes finished jobs, webhook deliveries and audit entries past their retention. */
export async function purgeOldRows(db: Executor): Promise<{ jobs: number; webhookDeliveries: number; auditLog: number }> {
  const count = async (q: ReturnType<typeof sql>) => (await rows<{ n: number }>(db, q))[0]?.n ?? 0;
  const jobs = await count(sql`with d as (
      delete from jobs where status in ('succeeded', 'failed', 'cancelled')
        and finished_at < now() - (${FINISHED_JOB_DAYS} * interval '1 day') returning 1)
    select count(*)::int as n from d`);
  const webhookDeliveries = await count(sql`with d as (
      delete from webhook_deliveries where received_at < now() - (${WEBHOOK_DELIVERY_DAYS} * interval '1 day') returning 1)
    select count(*)::int as n from d`);
  const auditLog = await count(sql`with d as (
      delete from audit_log where created_at < now() - (${AUDIT_LOG_DAYS} * interval '1 day') returning 1)
    select count(*)::int as n from d`);
  return { jobs: Number(jobs), webhookDeliveries: Number(webhookDeliveries), auditLog: Number(auditLog) };
}

/** Featured repositories by rank (RM-0507). */
export async function listFeaturedRepositories(
  db: Executor,
): Promise<Array<{ id: string; owner: string; name: string; githubRepoId: number | null; featuredRank: number }>> {
  const out = await rows<{ id: string; owner: string; name: string; github_repo_id: number | null; featured_rank: number }>(
    db,
    sql`select id, owner, name, github_repo_id, featured_rank from repositories
        where featured_rank is not null order by featured_rank`,
  );
  return out.map((r) => ({
    id: r.id,
    owner: r.owner,
    name: r.name,
    githubRepoId: r.github_repo_id === null ? null : Number(r.github_repo_id),
    featuredRank: Number(r.featured_rank),
  }));
}

/** Marks a snapshot pinned (featured snapshots are never cleaned up). */
export async function setSnapshotPinned(db: Executor, id: string, pinned: boolean): Promise<void> {
  await db.execute(sql`update snapshots set pinned = ${pinned} where id = ${id}`);
}

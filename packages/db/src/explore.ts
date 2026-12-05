import { sql } from "drizzle-orm";
import type { Executor } from "./client";
import type { SnapshotStats } from "./schema/core";

/** Featured repositories for `/explore` and the sitemap (RM-0803, 05 §9.2). */

export interface ExploreItem {
  owner: string;
  name: string;
  description: string | null;
  stars: number | null;
  rank: number;
  snapshotId: string;
  commitSha: string;
  finishedAt: Date | null;
  stats: SnapshotStats;
}

export interface ExplorePage {
  items: ExploreItem[];
  /** The rank to pass as `cursor` for the next page, or null on the last page. */
  nextCursor: number | null;
}

export const EXPLORE_MAX_LIMIT = 200;

const rows = async <T>(db: Executor, query: ReturnType<typeof sql>): Promise<T[]> =>
  [...((await db.execute(query)) as unknown as Iterable<T>)];

type Row = {
  owner: string;
  name: string;
  description: string | null;
  stars: number | null;
  featured_rank: number;
  snapshot_id: string;
  commit_sha: string;
  finished_at: Date | string | null;
  stats: SnapshotStats;
};

/**
 * Public, unblocked featured repositories that have a ready map, in rank order. Each comes with
 * its newest ready snapshot. `framework` matches an engine framework id (`next`, `vite`, …);
 * `cursor` is the last rank of the previous page.
 */
export async function listExplore(
  db: Executor,
  options: { framework?: string | null; cursor?: number | null; limit?: number } = {},
): Promise<ExplorePage> {
  const limit = Math.min(Math.max(1, options.limit ?? 48), EXPLORE_MAX_LIMIT);
  const framework = options.framework ?? null;
  const cursor = options.cursor ?? 0;
  const out = await rows<Row>(
    db,
    sql`select r.owner, r.name, r.description, r.stars, r.featured_rank,
               s.id as snapshot_id, s.commit_sha, s.finished_at, s.stats
          from repositories r
          join lateral (
            select id, commit_sha, finished_at, stats from snapshots
             where repository_id = r.id and status = 'ready' and stats is not null
             order by finished_at desc nulls last
             limit 1
          ) s on true
         where r.featured_rank is not null
           and r.featured_rank > ${cursor}
           and not r.is_private
           and r.blocked_reason is null
           and (${framework}::text is null or s.stats -> 'frameworks' ? ${framework}::text)
         order by r.featured_rank
         limit ${limit + 1}`,
  );
  const page = out.slice(0, limit);
  return {
    items: page.map((r) => ({
      owner: r.owner,
      name: r.name,
      description: r.description,
      stars: r.stars === null ? null : Number(r.stars),
      rank: Number(r.featured_rank),
      snapshotId: r.snapshot_id,
      commitSha: r.commit_sha,
      finishedAt: r.finished_at === null ? null : new Date(r.finished_at),
      stats: r.stats,
    })),
    nextCursor: out.length > limit ? Number(page[page.length - 1]!.featured_rank) : null,
  };
}

/** Frameworks found among explore repositories, most common first (for the filter chips). */
export async function listExploreFrameworks(db: Executor): Promise<Array<{ framework: string; count: number }>> {
  const out = await rows<{ framework: string; count: number | string }>(
    db,
    sql`select f.framework, count(*) as count
          from repositories r
          join lateral (
            select stats from snapshots
             where repository_id = r.id and status = 'ready' and stats is not null
             order by finished_at desc nulls last
             limit 1
          ) s on true
          cross join lateral jsonb_array_elements_text(s.stats -> 'frameworks') as f(framework)
         where r.featured_rank is not null and not r.is_private and r.blocked_reason is null
         group by f.framework
         order by count(*) desc, f.framework`,
  );
  return out.map((r) => ({ framework: r.framework, count: Number(r.count) }));
}

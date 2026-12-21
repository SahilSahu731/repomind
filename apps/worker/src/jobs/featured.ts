import { ENGINE_COMPAT } from "@repomind/core";
import {
  enqueue,
  ensureRepository,
  ensureSnapshotRow,
  listFeaturedRepositories,
  PRIORITY,
  putRef,
  setFeaturedRank,
  setRepositoryHead,
  type Db,
} from "@repomind/db";
import { resolveRef } from "@repomind/github/server";
import type { Logger } from "pino";
import { z } from "zod";
import type { Handler } from "../runtime/worker";

/** Featured repositories (RM-0507): seeded from seed/featured.json, refreshed weekly. */

export const featuredListSchema = z
  .array(z.strictObject({ owner: z.string().regex(/^[\w.-]+$/), repo: z.string().regex(/^[\w.-]+$/), rank: z.number().int().positive() }))
  .superRefine((list, ctx) => {
    const names = new Set<string>();
    const ranks = new Set<number>();
    for (const r of list) {
      const name = `${r.owner}/${r.repo}`.toLowerCase();
      if (names.has(name)) ctx.addIssue({ code: "custom", message: `duplicate ${name}` });
      if (ranks.has(r.rank)) ctx.addIssue({ code: "custom", message: `duplicate rank ${r.rank}` });
      names.add(name);
      ranks.add(r.rank);
    }
  });
export type FeaturedList = z.infer<typeof featuredListSchema>;

export interface FeaturedDeps {
  db: Db;
  log: Logger;
  fetch?: typeof fetch;
  concurrency?: number;
}

async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]!);
    }),
  );
}

/** Upserts the list (setting ranks, clearing dropped ones) and enqueues metadata syncs. */
export async function seedFeatured(deps: FeaturedDeps, list: FeaturedList): Promise<{ seeded: number; unfeatured: number }> {
  const parsed = featuredListSchema.parse(list);
  const keep = new Set<string>();
  for (const item of parsed) {
    const repo = await ensureRepository(deps.db, item.owner, item.repo);
    await setFeaturedRank(deps.db, repo.id, item.rank);
    keep.add(repo.id);
    await enqueue(deps.db, { kind: "repo_sync", payload: { repositoryId: repo.id }, priority: PRIORITY.FEATURED });
  }
  let unfeatured = 0;
  for (const r of await listFeaturedRepositories(deps.db))
    if (!keep.has(r.id)) {
      await setFeaturedRank(deps.db, r.id, null);
      unfeatured++;
    }
  return { seeded: parsed.length, unfeatured };
}

export interface RefreshResult {
  checked: number;
  enqueued: number;
  ready: number;
  failed: Array<{ repo: string; error: string }>;
}

/** Re-checks every featured repo's head (ls-refs: no API quota) and enqueues snapshots for new commits. */
export async function refreshFeatured(deps: FeaturedDeps): Promise<RefreshResult> {
  const out: RefreshResult = { checked: 0, enqueued: 0, ready: 0, failed: [] };
  const repos = await listFeaturedRepositories(deps.db);
  await eachLimit(repos, deps.concurrency ?? 8, async (r) => {
    const name = `${r.owner}/${r.name}`;
    try {
      const head = await resolveRef({ owner: r.owner, repo: r.name, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
      await setRepositoryHead(deps.db, r.id, head.commitSha);
      await putRef(deps.db, r.id, "HEAD", head.commitSha);
      const s = await ensureSnapshotRow(deps.db, {
        repositoryId: r.id,
        commitSha: head.commitSha,
        compat: ENGINE_COMPAT,
        priority: PRIORITY.FEATURED,
        reason: "featured",
      });
      out.checked++;
      if (s.state === "ready") out.ready++;
      else if (s.state === "pending") out.enqueued++;
      else out.failed.push({ repo: name, error: s.snapshot.errorCode ?? "failed" });
    } catch (error) {
      out.failed.push({ repo: name, error: error instanceof Error ? error.message : String(error) });
    }
  });
  if (out.failed.length > 0) deps.log.warn({ failed: out.failed }, "featured refresh had failures");
  return out;
}

export function featuredRefreshHandler(deps: FeaturedDeps): Handler<"featured_refresh"> {
  return async (ctx) => ({ result: await refreshFeatured({ ...deps, log: ctx.log }) });
}

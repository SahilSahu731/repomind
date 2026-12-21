import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { Executor } from "./client";
import { repositories, repositoryRefs } from "./schema/core";

/** Repositories and the ref → commit cache (05 §5, 04 §5, RM-0404). */

export type Repository = typeof repositories.$inferSelect;

export async function getRepositoryByFullName(db: Executor, owner: string, name: string): Promise<Repository | null> {
  const [row] = await db
    .select()
    .from(repositories)
    .where(eq(repositories.fullNameLower, `${owner}/${name}`.toLowerCase()))
    .limit(1);
  return row ?? null;
}

export async function getRepositoryById(db: Executor, id: string): Promise<Repository | null> {
  const [row] = await db.select().from(repositories).where(eq(repositories.id, id)).limit(1);
  return row ?? null;
}

/**
 * The row for `owner/name`, created without GitHub metadata if it doesn't exist yet (a first
 * visit before metadata sync). Safe under concurrency.
 */
export async function ensureRepository(db: Executor, owner: string, name: string): Promise<Repository> {
  const [inserted] = await db
    .insert(repositories)
    .values({ owner, name })
    .onConflictDoNothing({ target: repositories.fullNameLower })
    .returning();
  return inserted ?? (await getRepositoryByFullName(db, owner, name))!;
}

export interface GitHubRepositoryMeta {
  githubRepoId: number;
  owner: string;
  name: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  description: string | null;
  stars: number | null;
  primaryLanguage: string | null;
  topics: string[];
  archived: boolean;
  pushedAt: Date | null;
  etag?: string | null;
}

/**
 * Creates or updates a repository from GitHub's metadata, keyed by GitHub's id so renames and
 * transfers update the owner and name in place (RM-0503). Runs in the caller's transaction if given one.
 */
export async function upsertRepositoryFromGitHub(
  db: Executor,
  meta: GitHubRepositoryMeta,
  options: {
    /**
     * The row this metadata was fetched for. If it has no GitHub id yet (a placeholder made before
     * metadata) and no row has this id, it is adopted even when GitHub reports a new name (a rename).
     */
    adoptId?: string;
  } = {},
): Promise<Repository> {
  const fullNameLower = `${meta.owner}/${meta.name}`.toLowerCase();
  const values = {
    githubRepoId: meta.githubRepoId,
    owner: meta.owner,
    name: meta.name,
    isPrivate: meta.isPrivate,
    defaultBranch: meta.defaultBranch,
    description: meta.description,
    stars: meta.stars,
    primaryLanguage: meta.primaryLanguage,
    topics: meta.topics,
    archived: meta.archived,
    pushedAt: meta.pushedAt,
    metadataEtag: meta.etag ?? null,
    metadataSyncedAt: new Date(),
  };

  // Another row may hold the name we're about to take:
  // - a placeholder made before metadata (no GitHub id): adopt it, or drop it if this repo already has a row;
  // - a different repo that used to have this name (renamed or deleted on GitHub): move it out of the way
  //   with a name GitHub can never produce, so its snapshots survive but it is no longer served.
  const [byName] = await db
    .select()
    .from(repositories)
    .where(
      and(
        eq(repositories.fullNameLower, fullNameLower),
        sql`${repositories.githubRepoId} is distinct from ${meta.githubRepoId}`,
      ),
    )
    .limit(1);
  const [byId] = await db.select().from(repositories).where(eq(repositories.githubRepoId, meta.githubRepoId)).limit(1);

  if (byName) {
    if (byName.githubRepoId === null && !byId) {
      const [adopted] = await db.update(repositories).set(values).where(eq(repositories.id, byName.id)).returning();
      return adopted!;
    }
    if (byName.githubRepoId === null) await db.delete(repositories).where(eq(repositories.id, byName.id));
    else
      await db
        .update(repositories)
        .set({ name: `${byName.name}#moved-${byName.githubRepoId}` })
        .where(eq(repositories.id, byName.id));
  }

  if (byId) {
    const [updated] = await db.update(repositories).set(values).where(eq(repositories.id, byId.id)).returning();
    return updated!;
  }
  if (options.adoptId) {
    const [adopted] = await db
      .update(repositories)
      .set(values)
      .where(and(eq(repositories.id, options.adoptId), sql`${repositories.githubRepoId} is null`))
      .returning();
    if (adopted) return adopted;
  }
  const [inserted] = await db
    .insert(repositories)
    .values(values)
    .onConflictDoUpdate({ target: repositories.githubRepoId, set: values })
    .returning();
  return inserted!;
}

/** Records a 304 from GitHub: metadata is unchanged but fresh. */
export async function touchRepositoryMetadata(db: Executor, id: string): Promise<void> {
  await db.update(repositories).set({ metadataSyncedAt: new Date() }).where(eq(repositories.id, id));
}

/** Records the default branch's current commit (used by the forward-only rule, 04 §6). */
export async function setRepositoryHead(db: Executor, id: string, headSha: string): Promise<void> {
  await db.update(repositories).set({ headSha, headCheckedAt: new Date() }).where(eq(repositories.id, id));
}

/**
 * Takes the one head check allowed per `windowMs` for a repository (RM-0902). Returns false when
 * another request, on any server, took it already. Claimed before asking GitHub, so a slow or
 * failing answer can't let more checks through.
 */
export async function claimHeadCheck(db: Executor, id: string, windowMs: number, now = new Date()): Promise<boolean> {
  const rows = await db
    .update(repositories)
    .set({ headCheckedAt: now })
    .where(
      and(
        eq(repositories.id, id),
        or(isNull(repositories.headCheckedAt), lte(repositories.headCheckedAt, new Date(now.getTime() - windowMs))),
      ),
    )
    .returning({ id: repositories.id });
  return rows.length > 0;
}

/** Forces the next page or embed to ask GitHub again, e.g. when a repository stopped being public. */
export async function expireRepositoryMetadata(db: Executor, id: string): Promise<void> {
  await db.update(repositories).set({ metadataSyncedAt: null, metadataEtag: null }).where(eq(repositories.id, id));
}

export async function setFeaturedRank(db: Executor, id: string, rank: number | null): Promise<void> {
  await db.update(repositories).set({ featuredRank: rank }).where(eq(repositories.id, id));
}

// --- Ref cache (04 §5) ---------------------------------------------------------------------------

export const REF_TTL_BRANCH_MS = 5 * 60 * 1000;
export const REF_TTL_TAG_MS = 60 * 60 * 1000;

/** How long a cached ref → commit answer stays valid: forever for full SHAs, 1 h for tags, 5 min otherwise. */
export function refTtlMs(ref: string): number {
  if (/^[0-9a-f]{40}$/.test(ref)) return Number.POSITIVE_INFINITY;
  if (ref.startsWith("refs/tags/")) return REF_TTL_TAG_MS;
  return REF_TTL_BRANCH_MS;
}

export interface CachedRef {
  commitSha: string;
  resolvedAt: Date;
}

/** The last known resolution of `ref`, however old (embeds show it while they check for a newer one). */
export async function getStoredRef(db: Executor, repositoryId: string, ref: string): Promise<CachedRef | null> {
  const [row] = await db
    .select({ commitSha: repositoryRefs.commitSha, resolvedAt: repositoryRefs.resolvedAt })
    .from(repositoryRefs)
    .where(and(eq(repositoryRefs.repositoryId, repositoryId), eq(repositoryRefs.ref, ref)))
    .limit(1);
  return row ?? null;
}

/** A cached resolution of `ref`, or null if there is none or it is older than its TTL. */
export async function getRef(db: Executor, repositoryId: string, ref: string, now = new Date()): Promise<CachedRef | null> {
  const row = await getStoredRef(db, repositoryId, ref);
  return row && now.getTime() - row.resolvedAt.getTime() <= refTtlMs(ref) ? row : null;
}

export async function putRef(db: Executor, repositoryId: string, ref: string, commitSha: string): Promise<void> {
  const resolvedAt = new Date();
  await db
    .insert(repositoryRefs)
    .values({ repositoryId, ref, commitSha, resolvedAt })
    .onConflictDoUpdate({ target: [repositoryRefs.repositoryId, repositoryRefs.ref], set: { commitSha, resolvedAt } });
}


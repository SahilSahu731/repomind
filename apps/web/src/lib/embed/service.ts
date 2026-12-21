import { CodedError, ERROR_CODES, PRIORITY, type CachedRef, type ErrorCode, type Repository, type Snapshot } from "@repomind/db";
import { GitHubError } from "@repomind/github/server";
import { isBot } from "@/lib/apiV1/bots";
import { isConnectionError } from "@/lib/dbOutage";
import type { Limiter } from "@/lib/apiV1/limits";
import { assertRepoParams, ensureSnapshot, loadRepository, METADATA_TTL_MS, parseRef, type ApiDeps } from "@/lib/apiV1/service";
import { Throttle } from "./lru";

/**
 * Which snapshot an embed or badge shows (04 §3.6, §4.4; RM-0901, RM-0902). A request for a mapped
 * repository only reads our database; GitHub is asked after the response, at most once per window.
 */

/** One freshness check per repository (or ref) in this time. */
export const HEAD_CHECK_WINDOW_MS = 10 * 60 * 1000;
/** How long a first-ever request may wait on GitHub before it gets the placeholder. */
const START_DEADLINE_MS = 4_000;

export interface EmbedStore {
  getStoredRef(repositoryId: string, ref: string): Promise<CachedRef | null>;
  claimHeadCheck(repositoryId: string, windowMs: number, now: Date): Promise<boolean>;
  setHead(repositoryId: string, commitSha: string): Promise<void>;
  setLatest(repositoryId: string, snapshotId: string): Promise<unknown>;
  expireMetadata(repositoryId: string): Promise<void>;
}

export interface EmbedDeps {
  api: ApiDeps;
  store: EmbedStore;
  limiter: Limiter;
  /** Runs work after the response is sent (`after()` in Next.js). */
  defer(work: () => Promise<void>): void;
  now(): Date;
  onAnalysis?(repo: string): void;
  startDeadlineMs?: number;
}

export interface EmbedRequest {
  owner: string;
  repo: string;
  ref: string;
  ip: string;
  userAgent: string | null;
}

export type Resolved =
  | { kind: "ready"; repository: Repository; snapshot: Snapshot }
  /** No map yet; one is on the way. */
  | { kind: "pending" }
  /** Private, blocked, missing, or not mappable. `reason` is safe to show. */
  | { kind: "unavailable"; reason: string };

/** The same words for private, blocked, and missing, so the image doesn't reveal which it is. */
const NOT_AVAILABLE = "RepoMind only maps public repositories it can read.";
const HIDDEN = new Set<string>(["REPO_NOT_FOUND", "REPO_PRIVATE", "REPO_BLOCKED", "INVALID_REPO_URL"]);
const PERMANENT = new Set<string>(["REPO_EMPTY", "REPO_TOO_LARGE", "LANGUAGE_UNSUPPORTED", "ANALYSIS_FAILED"]);
const FULL_SHA = /^[0-9a-f]{40}$/;

/** An answer for errors that will not go away by themselves; null for outages. */
function explain(error: unknown): Resolved | null {
  const code = error instanceof CodedError || error instanceof GitHubError ? (error.code as string) : null;
  if (!code) return null;
  if (HIDDEN.has(code)) return { kind: "unavailable", reason: NOT_AVAILABLE };
  if (code === "REF_NOT_FOUND" || code === "INVALID_INPUT") return { kind: "unavailable", reason: "There is no branch, tag, or commit with that name." };
  if (PERMANENT.has(code)) return { kind: "unavailable", reason: ERROR_CODES[code as ErrorCode].message };
  return null;
}

export function createEmbedService(makeDeps: () => EmbedDeps) {
  const headChecks = new Throttle(HEAD_CHECK_WINDOW_MS);
  /** Repositories GitHub said aren't there, so a broken README can't make us ask on every view. */
  const missing = new Map<string, number>();

  const isMissing = (key: string, now: number): boolean => {
    const at = missing.get(key);
    return at !== undefined && now - at < HEAD_CHECK_WINDOW_MS;
  };
  const noteMissing = (key: string, now: number): void => {
    if (missing.size >= 5_000) missing.clear();
    missing.set(key, now);
  };

  /** Starts the first analysis (04 §3.6). Bots and callers over the limit get the placeholder only. */
  async function start(deps: EmbedDeps, r: EmbedRequest, key: string): Promise<Resolved> {
    if (isBot(r.userAgent)) return { kind: "pending" };
    if (!(await deps.limiter("embedStart", r.ip)).success) return { kind: "pending" };
    try {
      const result = await ensureSnapshot(deps.api, r.owner, r.repo, r.ref, {
        reason: "embed",
        priority: PRIORITY.EMBED_REFRESH,
        beforeNewAnalysis: async () => deps.onAnalysis?.(`${r.owner}/${r.repo}`),
      });
      if (result.status === 202) return { kind: "pending" };
      const snapshot = await deps.api.store.getSnapshotById(result.snapshot.id);
      const repository = snapshot && (await deps.api.store.getRepositoryById(snapshot.repositoryId));
      return snapshot && repository ? { kind: "ready", repository, snapshot } : { kind: "pending" };
    } catch (error) {
      if (isConnectionError(error)) throw error;
      const known = explain(error);
      if (!known) return { kind: "pending" }; // GitHub is down or analyses are paused: try again next time.
      if (error instanceof GitHubError && error.code === "REPO_NOT_FOUND") noteMissing(key, deps.now().getTime());
      return known;
    }
  }

  /** `start`, but never longer than a README reader's image proxy would wait. The work carries on. */
  async function startWithin(deps: EmbedDeps, r: EmbedRequest, key: string): Promise<Resolved> {
    const work = start(deps, r, key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), deps.startDeadlineMs ?? START_DEADLINE_MS);
    });
    const result = await Promise.race([work, late]).finally(() => clearTimeout(timer));
    if (result) return result;
    deps.defer(() => work.then(() => undefined, () => undefined));
    return { kind: "pending" };
  }

  /** After the response: did the branch move? If so, queue an analysis (RM-0902). */
  function checkFreshness(deps: EmbedDeps, repository: Repository, snapshot: Snapshot, ref: string, resolvedAt: Date | null): void {
    const now = deps.now();
    if (FULL_SHA.test(ref)) return;
    if (resolvedAt && now.getTime() - resolvedAt.getTime() < HEAD_CHECK_WINDOW_MS) return;
    if (!headChecks.take(`${repository.id}:${ref}`, now.getTime())) return;
    const { api, store } = deps;
    deps.defer(async () => {
      try {
        // Named refs are checked once per server and window; the default branch once across all servers.
        if (!ref && !(await store.claimHeadCheck(repository.id, HEAD_CHECK_WINDOW_MS, now))) return;
        const head = await api.github.resolveRef(repository.owner, repository.name, ref);
        if (head.path) return;
        if (!ref) {
          await store.setHead(repository.id, head.commitSha);
          await api.store.putRef(repository.id, "HEAD", head.commitSha);
        }
        if (head.commitSha === snapshot.commitSha) {
          if (ref) await api.store.putRef(repository.id, ref, head.commitSha);
          return;
        }
        if (!api.analysisEnabled) return;
        const next = await api.store.ensureSnapshotRow({
          repositoryId: repository.id,
          commitSha: head.commitSha,
          compat: api.compat,
          priority: PRIORITY.EMBED_REFRESH,
          reason: "embed",
          now,
        });
        if (next.state !== "ready") return; // A named ref keeps pointing at the old map until the new one is ready.
        if (ref) await api.store.putRef(repository.id, ref, head.commitSha);
        else await store.setLatest(repository.id, next.snapshot.id);
      } catch (error) {
        if (error instanceof GitHubError && error.code === "REPO_NOT_FOUND") {
          // Deleted or made private: have the next request ask GitHub before showing anything.
          await store.expireMetadata(repository.id).catch(() => undefined);
          return;
        }
        console.warn("[embed] freshness check failed:", (error as Error).message.slice(0, 160));
      }
    });
  }

  return async function resolveEmbed(r: EmbedRequest): Promise<Resolved> {
    try {
      assertRepoParams(r.owner, r.repo);
      parseRef(r.ref);
    } catch (error) {
      return explain(error) ?? { kind: "unavailable", reason: NOT_AVAILABLE };
    }
    const deps = makeDeps();
    const { api, store } = deps;
    const key = `${r.owner}/${r.repo}`.toLowerCase();
    const now = deps.now().getTime();
    if (isMissing(key, now)) return { kind: "unavailable", reason: NOT_AVAILABLE };

    let repository = await api.store.findRepository(r.owner, r.repo);
    if (!repository) return startWithin(deps, r, key);
    if (repository.blockedReason) return { kind: "unavailable", reason: NOT_AVAILABLE };
    const synced = repository.metadataSyncedAt?.getTime() ?? 0;
    if (now - synced >= METADATA_TTL_MS && !isBot(r.userAgent)) {
      // Once a day, make sure it still exists and is still public before showing its structure.
      try {
        repository = await loadRepository(api, r.owner, r.repo);
      } catch (error) {
        if (isConnectionError(error)) throw error;
        const known = explain(error);
        if (known) {
          noteMissing(key, now);
          return known;
        }
      }
    }
    if (repository.isPrivate) return { kind: "unavailable", reason: NOT_AVAILABLE };

    let snapshot: Snapshot | null;
    let resolvedAt: Date | null = null;
    if (!r.ref) {
      snapshot = await api.store.getLatestReady(repository.id);
      resolvedAt = repository.headCheckedAt;
    } else if (FULL_SHA.test(r.ref)) {
      snapshot = await api.store.getSnapshot(repository.id, r.ref, api.compat);
    } else {
      const stored = await store.getStoredRef(repository.id, r.ref);
      snapshot = stored && (await api.store.getSnapshot(repository.id, stored.commitSha, api.compat));
      resolvedAt = stored?.resolvedAt ?? null;
    }
    if (snapshot?.status !== "ready") return startWithin(deps, r, key);
    if (!isBot(r.userAgent)) checkFreshness(deps, repository, snapshot, r.ref, resolvedAt);
    return { kind: "ready", repository, snapshot };
  };
}

import "server-only";
import { ENGINE_COMPAT } from "@repomind/core/graph";
import {
  ensureSnapshotRow,
  getActiveJobByDedupeKey,
  getJob,
  getLatestReadySnapshot,
  getRef,
  getRepositoryByFullName,
  getRepositoryById,
  getSnapshot,
  getSnapshotById,
  putRef,
  queuePosition,
  upsertRepositoryFromGitHub,
} from "@repomind/db";
import { getRepository, resolveRef } from "@repomind/github/server";
import { artifactStoreFromEnv, fsStoreDirFromEnv, type ArtifactStore } from "@repomind/storage";
import { CodedError } from "@repomind/db";
import { dbRecentlyDown } from "@/lib/dbOutage";
import { getRepomindDb } from "@/lib/repomindDb";
import type { ApiDeps } from "./service";

const GITHUB_TIMEOUT_MS = 5000;
const token = () => (process.env.GITHUB_TOKEN ? { token: process.env.GITHUB_TOKEN } : {});

let store: ArtifactStore | null | undefined;
export function artifactStore(): ArtifactStore | null {
  if (store === undefined) {
    try {
      store = artifactStoreFromEnv();
    } catch {
      store = null; // Storage isn't configured (no R2, MinIO, or ARTIFACT_STORE_DIR).
    }
  }
  return store;
}

/** `false` (or `0`) stops new analyses; cached maps keep working (05 §19). */
export function analysisEnabled(): boolean {
  return !/^(false|0|off)$/i.test(process.env.ANALYSIS_ENABLED ?? "true");
}

/** The real dependencies: pooled Postgres, GitHub, and R2. Throws UPSTREAM_UNAVAILABLE without a database, or right after it failed to connect. */
export function apiDeps(): ApiDeps {
  const handle = getRepomindDb();
  // No database, or it just failed to connect: answer at once rather than wait for another timeout.
  if (!handle || dbRecentlyDown()) throw new CodedError("UPSTREAM_UNAVAILABLE");
  const { db } = handle;
  return {
    compat: ENGINE_COMPAT,
    analysisEnabled: analysisEnabled(),
    graphUrl(snapshot, repository) {
      if (!snapshot.artifactKey) return null;
      if (repository.isPrivate) return `/-/api/v1/snapshots/${snapshot.id}/graph`;
      // The local disk store is served by this app itself: same-origin, whatever port dev runs on.
      if (fsStoreDirFromEnv()) return `/-/dev-artifacts/public/${snapshot.artifactKey}`;
      return artifactStore()?.publicUrl(snapshot.artifactKey) ?? null;
    },
    github: {
      resolveRef: (owner, repo, ref) => resolveRef({ owner, repo, refAndPath: ref, timeoutMs: GITHUB_TIMEOUT_MS, ...token() }),
      getRepository: async (owner, repo) => {
        const result = await getRepository(owner, repo, { timeoutMs: GITHUB_TIMEOUT_MS, ...token() });
        if (result.status !== "ok") throw new Error("Unexpected 304 without an ETag");
        return result.repository;
      },
    },
    store: {
      findRepository: (owner, name) => getRepositoryByFullName(db, owner, name),
      getRepositoryById: (id) => getRepositoryById(db, id),
      saveRepositoryMeta: (meta, adoptId) =>
        db.transaction((tx) => upsertRepositoryFromGitHub(tx, meta, adoptId ? { adoptId } : {})),
      getCachedRef: async (repositoryId, ref) => (await getRef(db, repositoryId, ref))?.commitSha ?? null,
      putRef: (repositoryId, ref, sha) => putRef(db, repositoryId, ref, sha),
      getSnapshot: (repositoryId, sha, compat) => getSnapshot(db, repositoryId, sha, compat),
      getLatestReady: (repositoryId) => getLatestReadySnapshot(db, repositoryId),
      getSnapshotById: (id) => getSnapshotById(db, id),
      ensureSnapshotRow: (input) => ensureSnapshotRow(db, input),
      getJob: (id) => getJob(db, id),
      getActiveSnapshotJob: (snapshotId) => getActiveJobByDedupeKey(db, `snapshot:${snapshotId}`),
      queuePosition: (id) => queuePosition(db, id),
    },
  };
}

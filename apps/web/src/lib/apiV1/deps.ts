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
import { createArtifactStore, storageConfigFromEnv, type ArtifactStore } from "@repomind/storage";
import { CodedError } from "@repomind/db";
import { getRepomindDb } from "@/lib/repomindDb";
import type { ApiDeps } from "./service";

const GITHUB_TIMEOUT_MS = 5000;
const token = () => (process.env.GITHUB_TOKEN ? { token: process.env.GITHUB_TOKEN } : {});

let store: ArtifactStore | null | undefined;
export function artifactStore(): ArtifactStore | null {
  if (store === undefined) {
    try {
      store = createArtifactStore(storageConfigFromEnv());
    } catch {
      store = null; // Storage isn't configured (local dev without MinIO).
    }
  }
  return store;
}

/** `false` (or `0`) stops new analyses; cached maps keep working (05 §19). */
export function analysisEnabled(): boolean {
  return !/^(false|0|off)$/i.test(process.env.ANALYSIS_ENABLED ?? "true");
}

/** The real dependencies: pooled Postgres, GitHub, and R2. Throws UPSTREAM_UNAVAILABLE without a database. */
export function apiDeps(): ApiDeps {
  const handle = getRepomindDb();
  if (!handle) throw new CodedError("UPSTREAM_UNAVAILABLE");
  const { db } = handle;
  return {
    compat: ENGINE_COMPAT,
    analysisEnabled: analysisEnabled(),
    graphUrl(snapshot, repository) {
      if (!snapshot.artifactKey) return null;
      if (repository.isPrivate) return `/-/api/v1/snapshots/${snapshot.id}/graph`;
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

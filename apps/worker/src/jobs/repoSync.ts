import { getRepositoryById, touchRepositoryMetadata, upsertRepositoryFromGitHub, type Db } from "@repomind/db";
import { getRepository, type InstallationTokenProvider } from "@repomind/github/server";
import type { Logger } from "pino";
import type { Handler } from "../runtime/worker";
import { toJobError } from "./mapError";

/** Repository metadata sync (RM-0503): at most daily, conditional on the ETag, rename-aware. */

export const METADATA_TTL_MS = 24 * 60 * 60 * 1000;

export interface SyncDeps {
  db: Db;
  tokens?: InstallationTokenProvider;
  /** Our own installation, for quota-free public reads (05 §19). */
  publicInstallationId?: number;
  fetch?: typeof fetch;
  log: Logger;
}

export type SyncOutcome = "fresh" | "not_modified" | "updated" | "moved";

export async function syncRepository(
  deps: SyncDeps,
  repositoryId: string,
  options: { force?: boolean; installationId?: number } = {},
): Promise<SyncOutcome> {
  const repo = await getRepositoryById(deps.db, repositoryId);
  if (!repo) throw new Error(`Repository ${repositoryId} not found`);
  const age = repo.metadataSyncedAt ? Date.now() - repo.metadataSyncedAt.getTime() : Number.POSITIVE_INFINITY;
  if (!options.force && age < METADATA_TTL_MS) return "fresh";

  const installationId = options.installationId ?? deps.publicInstallationId;
  const token = installationId !== undefined && deps.tokens ? await deps.tokens.getToken(installationId) : undefined;
  const result = await getRepository(repo.owner, repo.name, {
    etag: repo.githubRepoId !== null ? repo.metadataEtag : null,
    ...(token ? { token } : {}),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    onRateLimit: (remaining, resource) => {
      if (remaining !== null && remaining < (token ? 500 : 6))
        deps.log.warn({ remaining, resource }, "GitHub rate limit low");
      else deps.log.debug({ remaining, resource }, "GitHub rate limit");
    },
  });
  if (result.status === "not_modified") {
    await touchRepositoryMetadata(deps.db, repo.id);
    return "not_modified";
  }
  await deps.db.transaction((tx) => upsertRepositoryFromGitHub(tx, { ...result.repository, etag: result.etag }, { adoptId: repo.id }));
  return result.moved ? "moved" : "updated";
}

export function repoSyncHandler(deps: SyncDeps): Handler<"repo_sync"> {
  return async (ctx) => {
    try {
      const outcome = await syncRepository({ ...deps, log: ctx.log }, ctx.job.payload.repositoryId, {
        force: true,
        ...(ctx.job.payload.installationId !== undefined ? { installationId: ctx.job.payload.installationId } : {}),
      });
      return { result: { outcome } };
    } catch (error) {
      throw toJobError(error);
    }
  };
}

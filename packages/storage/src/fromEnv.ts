import path from "node:path";
import { createFsArtifactStore } from "./fsStore";
import { createArtifactStore, storageConfigFromEnv, type ArtifactStore } from "./store";

type Env = Record<string, string | undefined>;

/** The local disk store's directory, or `null` when R2/MinIO is in use. Throws in production. */
export function fsStoreDirFromEnv(env: Env = process.env): string | null {
  const dir = env.ARTIFACT_STORE_DIR;
  if (!dir) return null;
  if (env.NODE_ENV === "production") throw new Error("ARTIFACT_STORE_DIR is for local development only");
  if (!path.isAbsolute(dir)) throw new Error("ARTIFACT_STORE_DIR must be an absolute path (the worker and web share it)");
  return dir;
}

/**
 * The artifact store for this process: the local disk store when `ARTIFACT_STORE_DIR` is set (dev),
 * otherwise R2 or MinIO from the `R2_*` variables. Throws when neither is configured.
 */
export function artifactStoreFromEnv(env: Env = process.env): ArtifactStore {
  const dir = fsStoreDirFromEnv(env);
  if (dir) {
    const site = env.NEXT_PUBLIC_SITE_URL || env.SITE_URL || "http://localhost:3000";
    return createFsArtifactStore({ dir, baseUrl: `${site.replace(/\/+$/, "")}/-/dev-artifacts` });
  }
  return createArtifactStore(storageConfigFromEnv(env));
}

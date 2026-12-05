import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { RepoGraph } from "@repomind/core";
import { assertGraphKey } from "./keys";
import { ArtifactNotFoundError, type ArtifactStore, type Visibility } from "./store";

/**
 * A local-development artifact store: graphs on disk instead of R2 or MinIO, so the worker and the
 * web app run without Docker or cloud storage. Selected by `ARTIFACT_STORE_DIR`; refused in
 * production. The web app serves public graphs from `/-/dev-artifacts/public/{key}`; private graphs
 * have no unauthenticated URL, so they need R2 or MinIO (signed URLs).
 */

export interface FsStoreConfig {
  /** Absolute directory shared by the worker and the web app. */
  dir: string;
  /** Origin and path of the web app's dev route, e.g. http://localhost:3000/-/dev-artifacts. */
  baseUrl: string;
}

const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const isGzip = (b: Uint8Array): boolean => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Where a key lives on disk. Keys are validated, so they can't climb out of `dir`. */
export function fsArtifactPath(dir: string, key: string, visibility: Visibility): string {
  assertGraphKey(key);
  return path.join(dir, visibility, key);
}

export function createFsArtifactStore(config: FsStoreConfig): ArtifactStore {
  const base = config.baseUrl.replace(/\/+$/, "");

  return {
    async putGraph(key, gz, o) {
      if (!isGzip(gz)) throw new Error("putGraph expects gzipped bytes");
      const actual = sha256Hex(gz);
      if (actual !== o.sha256) throw new Error(`sha256 mismatch for ${key}: expected ${o.sha256}, got ${actual}`);
      const file = fsArtifactPath(config.dir, key, o.visibility);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, gz);
    },

    async getGraph(key, visibility) {
      let bytes: Uint8Array;
      try {
        bytes = await readFile(fsArtifactPath(config.dir, key, visibility));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ArtifactNotFoundError(key);
        throw error;
      }
      if (isGzip(bytes)) bytes = gunzipSync(bytes);
      const graph = JSON.parse(Buffer.from(bytes).toString("utf8")) as RepoGraph;
      if (graph.format !== "repomind-graph" || !Array.isArray(graph.files))
        throw new Error(`Artifact ${key} is not a RepoMind graph`);
      return graph;
    },

    publicUrl(key) {
      assertGraphKey(key);
      return `${base}/public/${key}`;
    },

    async signedUrl(key) {
      assertGraphKey(key);
      throw new Error("Private graphs need R2 or MinIO: the local disk store can't sign URLs");
    },

    async delete(key, visibility) {
      await rm(fsArtifactPath(config.dir, key, visibility), { force: true });
    },
  };
}

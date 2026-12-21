import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArtifactNotFoundError, artifactStoreFromEnv, createFsArtifactStore, fsStoreDirFromEnv } from "../src/index";
import { GRAPH, gz, KEY } from "./fixtures";

describe("createFsArtifactStore (local development)", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "rm-artifacts-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("round-trips a graph and serves it from the dev route", async () => {
    const store = createFsArtifactStore({ dir, baseUrl: "http://localhost:3000/-/dev-artifacts/" });
    const { gz: bytes, sha256 } = gz();
    await store.putGraph(KEY, bytes, { visibility: "public", sha256 });
    expect(await store.getGraph(KEY, "public")).toEqual(GRAPH);
    expect(store.publicUrl(KEY)).toBe(`http://localhost:3000/-/dev-artifacts/public/${KEY}`);
    await expect(store.signedUrl(KEY)).rejects.toThrow(/R2 or MinIO/);
    // Visibility is a separate directory, like the two buckets.
    await expect(store.getGraph(KEY, "private")).rejects.toBeInstanceOf(ArtifactNotFoundError);
    await store.delete(KEY, "public");
    await expect(store.getGraph(KEY, "public")).rejects.toBeInstanceOf(ArtifactNotFoundError);
  });

  it("rejects bad keys, bad hashes, and non-gzip bytes", async () => {
    const store = createFsArtifactStore({ dir, baseUrl: "http://x" });
    const { gz: bytes, sha256 } = gz();
    await expect(store.putGraph("../../etc/passwd", bytes, { visibility: "public", sha256 })).rejects.toThrow(/Not a graph/);
    await expect(store.putGraph(KEY, bytes, { visibility: "public", sha256: "0".repeat(64) })).rejects.toThrow(/sha256/);
    await expect(store.putGraph(KEY, Buffer.from("{}"), { visibility: "public", sha256 })).rejects.toThrow(/gzipped/);
  });
});

describe("artifactStoreFromEnv", () => {
  it("uses the disk store when ARTIFACT_STORE_DIR is set", () => {
    const store = artifactStoreFromEnv({ ARTIFACT_STORE_DIR: "/tmp/a", NEXT_PUBLIC_SITE_URL: "http://localhost:4000" });
    expect(store.publicUrl(KEY)).toBe(`http://localhost:4000/-/dev-artifacts/public/${KEY}`);
  });

  it("refuses the disk store in production and relative paths", () => {
    expect(() => fsStoreDirFromEnv({ ARTIFACT_STORE_DIR: "/tmp/a", NODE_ENV: "production" })).toThrow(/development only/);
    expect(() => fsStoreDirFromEnv({ ARTIFACT_STORE_DIR: "artifacts" })).toThrow(/absolute/);
    expect(fsStoreDirFromEnv({})).toBeNull();
  });

  it("falls back to R2 settings and fails without them", () => {
    expect(() => artifactStoreFromEnv({})).toThrow(/Missing environment variable/);
  });
});

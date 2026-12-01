import type { S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";
import { assertGraphKey, createArtifactStore, graphArtifactKey, storageConfigFromEnv, type StorageConfig } from "../src/index";
import { gz, KEY, SHA } from "./fixtures";

const config: StorageConfig = {
  endpoint: "http://localhost:9000",
  accessKeyId: "k",
  secretAccessKey: "s",
  publicBucket: "pub",
  privateBucket: "priv",
  publicBaseUrl: "https://cdn.example.com/",
  forcePathStyle: true,
};

/** Records commands instead of calling S3. */
function fakeClient(reply: (input: Record<string, unknown>, name: string) => unknown = () => ({})) {
  const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
  const client = {
    config: {},
    send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      sent.push({ name: command.constructor.name, input: command.input });
      return reply(command.input, command.constructor.name);
    },
  } as unknown as S3Client;
  return { client, sent };
}

describe("graphArtifactKey (05 §8.1)", () => {
  const uuid = "0b3f6a6e-8b1d-4c5e-9a57-0d5e2b9c1a11";
  it("uses compat, the GitHub id, and the commit", () => {
    expect(graphArtifactKey({ compat: 2, githubRepoId: 123, repositoryId: uuid, commitSha: SHA })).toBe(KEY);
  });
  it("falls back to r{uuid} without a GitHub id", () => {
    expect(graphArtifactKey({ compat: 2, githubRepoId: null, repositoryId: uuid, commitSha: SHA })).toBe(
      `g/2/r${uuid}/${SHA}.json`,
    );
  });
  it("rejects bad input and foreign keys", () => {
    expect(() => graphArtifactKey({ compat: 2, repositoryId: uuid, commitSha: "abc" })).toThrow();
    expect(() => graphArtifactKey({ compat: 0, repositoryId: uuid, commitSha: SHA })).toThrow();
    expect(() => graphArtifactKey({ compat: 2, repositoryId: "../x", commitSha: SHA })).toThrow();
    expect(() => assertGraphKey("../../etc/passwd")).toThrow();
    expect(() => assertGraphKey(`g/2/123/${SHA}.json/../x`)).toThrow();
    expect(() => assertGraphKey(KEY)).not.toThrow();
  });
});

describe("ArtifactStore", () => {
  it("uploads gzip with immutable headers and metadata to the public bucket", async () => {
    const { client, sent } = fakeClient();
    const store = createArtifactStore(config, client);
    const body = gz();
    await store.putGraph(KEY, body.gz, { visibility: "public", sha256: body.sha256, engineVersion: "0.1.0" });
    expect(sent[0]!.name).toBe("PutObjectCommand");
    expect(sent[0]!.input).toMatchObject({
      Bucket: "pub",
      Key: KEY,
      ContentType: "application/json",
      ContentEncoding: "gzip",
      CacheControl: "public, max-age=31536000, immutable",
      Metadata: { sha256: body.sha256, "engine-version": "0.1.0" },
    });
  });

  it("keeps private artifacts out of shared caches", async () => {
    const { client, sent } = fakeClient();
    const body = gz();
    await createArtifactStore(config, client).putGraph(KEY, body.gz, { visibility: "private", sha256: body.sha256 });
    expect(sent[0]!.input).toMatchObject({ Bucket: "priv", CacheControl: "private, no-store" });
  });

  it("refuses non-gzip bodies and checksum mismatches", async () => {
    const { client, sent } = fakeClient();
    const store = createArtifactStore(config, client);
    const body = gz();
    await expect(store.putGraph(KEY, Buffer.from("{}"), { visibility: "public", sha256: body.sha256 })).rejects.toThrow(/gzip/);
    await expect(store.putGraph(KEY, body.gz, { visibility: "public", sha256: "0".repeat(64) })).rejects.toThrow(/sha256/);
    expect(sent).toHaveLength(0);
  });

  it("reads and gunzips graphs, verifying the checksum", async () => {
    const body = gz();
    const reply = (meta: Record<string, string>) => () => ({
      Body: { transformToByteArray: async () => new Uint8Array(body.gz) },
      Metadata: meta,
    });
    const ok = createArtifactStore(config, fakeClient(reply({ sha256: body.sha256 })).client);
    expect((await ok.getGraph(KEY, "public")).files).toEqual([{ path: "index.ts" }]);
    const bad = createArtifactStore(config, fakeClient(reply({ sha256: "0".repeat(64) })).client);
    await expect(bad.getGraph(KEY, "public")).rejects.toThrow(/corrupt/);
  });

  it("maps missing objects to ArtifactNotFoundError", async () => {
    const { client } = fakeClient(() => {
      throw Object.assign(new Error("nope"), { name: "NoSuchKey" });
    });
    await expect(createArtifactStore(config, client).getGraph(KEY, "private")).rejects.toMatchObject({
      name: "ArtifactNotFoundError",
    });
  });

  it("builds public URLs on the CDN and signs private ones", async () => {
    const store = createArtifactStore(config);
    expect(store.publicUrl(KEY)).toBe(`https://cdn.example.com/${KEY}`);
    const signed = new URL(await store.signedUrl(KEY, 60));
    expect(signed.pathname).toBe(`/priv/${KEY}`);
    expect(signed.searchParams.get("X-Amz-Expires")).toBe("60");
  });
});

describe("storageConfigFromEnv (05 §19)", () => {
  const env = {
    R2_ACCOUNT_ID: "acc",
    R2_ACCESS_KEY_ID: "k",
    R2_SECRET_ACCESS_KEY: "s",
    R2_PUBLIC_BUCKET: "pub",
    R2_PRIVATE_BUCKET: "priv",
    ARTIFACT_PUBLIC_BASE_URL: "https://cdn.repomind.dev/",
  };
  it("targets R2 by account id", () => {
    expect(storageConfigFromEnv(env)).toMatchObject({
      endpoint: "https://acc.r2.cloudflarestorage.com",
      publicBaseUrl: "https://cdn.repomind.dev",
      forcePathStyle: false,
      region: "auto",
    });
  });
  it("uses R2_ENDPOINT (MinIO) with path-style URLs", () => {
    expect(storageConfigFromEnv({ ...env, R2_ENDPOINT: "http://localhost:9000" })).toMatchObject({
      endpoint: "http://localhost:9000",
      forcePathStyle: true,
    });
  });
  it("names the missing variable", () => {
    expect(() => storageConfigFromEnv({})).toThrow(/R2_ACCESS_KEY_ID|R2_ACCOUNT_ID/);
  });
});

import { CreateBucketCommand, PutBucketPolicyCommand } from "@aws-sdk/client-s3";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createArtifactStore, createS3Client, type StorageConfig } from "../src/index";
import { GRAPH, gz, KEY } from "./fixtures";

/**
 * RM-0406 against a real S3 API. Set TEST_S3_ENDPOINT (e.g. http://127.0.0.1:9000 from
 * docker-compose.dev.yml); credentials default to the compose stack's.
 */
const endpoint = process.env.TEST_S3_ENDPOINT;
if (!endpoint && process.env.REPOMIND_INTEGRATION === "1")
  throw new Error("REPOMIND_INTEGRATION=1 but TEST_S3_ENDPOINT is not set");

(endpoint ? describe : describe.skip)("ArtifactStore on MinIO", () => {
  const suffix = randomBytes(4).toString("hex");
  const config: StorageConfig = {
    endpoint: endpoint ?? "",
    accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "repomind",
    secretAccessKey: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "repomind-dev-secret",
    publicBucket: `test-pub-${suffix}`,
    privateBucket: `test-priv-${suffix}`,
    publicBaseUrl: `${endpoint}/test-pub-${suffix}`,
    region: "us-east-1",
    forcePathStyle: true,
  };
  const store = createArtifactStore(config);

  beforeAll(async () => {
    const s3 = createS3Client(config);
    await s3.send(new CreateBucketCommand({ Bucket: config.publicBucket }));
    await s3.send(new CreateBucketCommand({ Bucket: config.privateBucket }));
    await s3.send(
      new PutBucketPolicyCommand({
        Bucket: config.publicBucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            { Effect: "Allow", Principal: { AWS: ["*"] }, Action: ["s3:GetObject"], Resource: [`arn:aws:s3:::${config.publicBucket}/*`] },
          ],
        }),
      }),
    );
  });

  it("round-trips a public graph and serves it gzipped with immutable caching", async () => {
    const body = gz();
    await store.putGraph(KEY, body.gz, { visibility: "public", sha256: body.sha256, engineVersion: "0.1.0" });
    expect(await store.getGraph(KEY, "public")).toEqual(GRAPH);

    // What a browser sees: fetch decompresses Content-Encoding: gzip transparently.
    const res = await fetch(store.publicUrl(KEY));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-amz-meta-sha256")).toBe(body.sha256);
    expect(await res.json()).toEqual(GRAPH);
  });

  it("keeps private graphs private but readable through signed URLs", async () => {
    const body = gz();
    await store.putGraph(KEY, body.gz, { visibility: "private", sha256: body.sha256 });
    const anonymous = await fetch(`${endpoint}/${config.privateBucket}/${KEY}`);
    expect(anonymous.status).toBe(403);
    const signed = await fetch(await store.signedUrl(KEY, 60));
    expect(signed.status).toBe(200);
    expect(await signed.json()).toEqual(GRAPH);
  });

  it("deletes, after which reads report not found", async () => {
    const body = gz();
    await store.putGraph(KEY, body.gz, { visibility: "private", sha256: body.sha256 });
    await store.delete(KEY, "private");
    await expect(store.getGraph(KEY, "private")).rejects.toMatchObject({ name: "ArtifactNotFoundError" });
  });
});

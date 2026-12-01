import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { RepoGraph } from "@repomind/core";
import { assertGraphKey } from "./keys";

/** The artifact store (05 §8, RM-0406): graph JSON, gzipped, in a public and a private bucket. */

export type Visibility = "public" | "private";

export interface PutGraphOptions {
  visibility: Visibility;
  /** Hex sha256 of `gz` (the stored bytes); checked before upload and stored as metadata. */
  sha256: string;
  engineVersion?: string;
}

export interface ArtifactStore {
  putGraph(key: string, gz: Buffer, o: PutGraphOptions): Promise<void>;
  /** Server-side read (embeds, files API). Throws ArtifactNotFoundError when missing. */
  getGraph(key: string, visibility: Visibility): Promise<RepoGraph>;
  /** `{ARTIFACT_PUBLIC_BASE_URL}/{key}`, e.g. https://cdn.repomind.dev/g/2/123/abc….json */
  publicUrl(key: string): string;
  /** A GET URL for the private bucket, valid for `ttlSeconds` (default 60). */
  signedUrl(key: string, ttlSeconds?: number): Promise<string>;
  delete(key: string, visibility: Visibility): Promise<void>;
}

export interface StorageConfig {
  /** S3 endpoint: `https://{accountId}.r2.cloudflarestorage.com` for R2, `http://localhost:9000` for MinIO. */
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBucket: string;
  privateBucket: string;
  /** Public origin for the public bucket, without a trailing slash. */
  publicBaseUrl: string;
  /** "auto" for R2. */
  region?: string;
  /** Path-style URLs; needed for MinIO. */
  forcePathStyle?: boolean;
}

export class ArtifactNotFoundError extends Error {
  override readonly name = "ArtifactNotFoundError";
  constructor(readonly key: string) {
    super(`Artifact not found: ${key}`);
  }
}

export const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
export const PRIVATE_CACHE_CONTROL = "private, no-store";

/**
 * Reads storage settings (05 §19). `R2_ENDPOINT` overrides the R2 endpoint (MinIO in dev and CI) and
 * switches to path-style URLs.
 */
export function storageConfigFromEnv(env: Record<string, string | undefined> = process.env): StorageConfig {
  const need = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`Missing environment variable ${name}`);
    return value;
  };
  const endpoint = env.R2_ENDPOINT || `https://${need("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`;
  return {
    endpoint,
    accessKeyId: need("R2_ACCESS_KEY_ID"),
    secretAccessKey: need("R2_SECRET_ACCESS_KEY"),
    publicBucket: need("R2_PUBLIC_BUCKET"),
    privateBucket: need("R2_PRIVATE_BUCKET"),
    publicBaseUrl: need("ARTIFACT_PUBLIC_BASE_URL").replace(/\/+$/, ""),
    region: env.R2_REGION || "auto",
    forcePathStyle: Boolean(env.R2_ENDPOINT),
  };
}

export function createS3Client(config: StorageConfig): S3Client {
  const options: S3ClientConfig = {
    endpoint: config.endpoint,
    region: config.region ?? "auto",
    forcePathStyle: config.forcePathStyle ?? false,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // R2 and MinIO don't need the SDK's default CRC checksums; we verify sha256 ourselves.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 3,
  };
  return new S3Client(options);
}

const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const isGzip = (b: Uint8Array): boolean => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

export function createArtifactStore(config: StorageConfig, client: S3Client = createS3Client(config)): ArtifactStore {
  const bucket = (v: Visibility) => (v === "public" ? config.publicBucket : config.privateBucket);
  const base = config.publicBaseUrl.replace(/\/+$/, "");

  return {
    async putGraph(key, gz, o) {
      assertGraphKey(key);
      if (!isGzip(gz)) throw new Error("putGraph expects gzipped bytes");
      const actual = sha256Hex(gz);
      if (actual !== o.sha256) throw new Error(`sha256 mismatch for ${key}: expected ${o.sha256}, got ${actual}`);
      await client.send(
        new PutObjectCommand({
          Bucket: bucket(o.visibility),
          Key: key,
          Body: gz,
          ContentLength: gz.length,
          ContentType: "application/json",
          ContentEncoding: "gzip",
          CacheControl: o.visibility === "public" ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL,
          Metadata: { sha256: o.sha256, ...(o.engineVersion ? { "engine-version": o.engineVersion } : {}) },
        }),
      );
    },

    async getGraph(key, visibility) {
      assertGraphKey(key);
      let bytes: Uint8Array;
      let expected: string | undefined;
      try {
        const out = await client.send(new GetObjectCommand({ Bucket: bucket(visibility), Key: key }));
        if (!out.Body) throw new ArtifactNotFoundError(key);
        bytes = await out.Body.transformToByteArray();
        expected = out.Metadata?.sha256;
      } catch (error) {
        if (error instanceof NoSuchKey || (error as { name?: string }).name === "NoSuchKey")
          throw new ArtifactNotFoundError(key);
        throw error;
      }
      // Some HTTP stacks decompress on the way in; accept both.
      if (isGzip(bytes)) {
        if (expected && sha256Hex(bytes) !== expected) throw new Error(`Artifact ${key} is corrupt (sha256 mismatch)`);
        bytes = gunzipSync(bytes);
      }
      const graph = JSON.parse(Buffer.from(bytes).toString("utf8")) as RepoGraph;
      if (graph.format !== "repomind-graph" || !Array.isArray(graph.files))
        throw new Error(`Artifact ${key} is not a RepoMind graph`);
      return graph;
    },

    publicUrl(key) {
      assertGraphKey(key);
      return `${base}/${key}`;
    },

    async signedUrl(key, ttlSeconds = 60) {
      assertGraphKey(key);
      return getSignedUrl(client, new GetObjectCommand({ Bucket: config.privateBucket, Key: key }), {
        expiresIn: ttlSeconds,
      });
    },

    async delete(key, visibility) {
      assertGraphKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket(visibility), Key: key }));
    },
  };
}

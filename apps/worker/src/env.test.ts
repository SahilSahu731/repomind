import { describe, expect, it } from "vitest";
import { parseWorkerEnv } from "./env";

describe("worker env", () => {
  it("applies defaults", () => {
    const env = parseWorkerEnv({ WORKER_ID: "w1" });
    expect(env).toMatchObject({
      WORKER_ID: "w1",
      WORKER_CONCURRENCY: 2,
      WORK_DIR: "/tmp/repomind",
      ANALYSIS_ENABLED: true,
    });
  });
  it("treats empty values as unset", () => {
    expect(parseWorkerEnv({ WORKER_CONCURRENCY: "" }).WORKER_CONCURRENCY).toBe(2);
  });
  it("rejects invalid values", () => {
    expect(() => parseWorkerEnv({ WORKER_CONCURRENCY: "0" })).toThrow(/WORKER_CONCURRENCY/);
    expect(() => parseWorkerEnv({ ANALYSIS_ENABLED: "yes" })).toThrow(/ANALYSIS_ENABLED/);
  });
});

describe("worker env (05 §19)", () => {
  it("requires the private key with the App id, and the secret with SITE_URL", () => {
    expect(() => parseWorkerEnv({ GITHUB_APP_ID: "1" })).toThrow(/GITHUB_APP_PRIVATE_KEY/);
    expect(() => parseWorkerEnv({ SITE_URL: "https://repomind.dev" })).toThrow(/INTERNAL_API_SECRET/);
  });
  it("lists everything missing for processing jobs at once", async () => {
    const { requireRuntimeEnv } = await import("./env");
    expect(() => requireRuntimeEnv(parseWorkerEnv({}))).toThrow(/DATABASE_DIRECT_URL.*R2_ACCOUNT_ID or R2_ENDPOINT/);
  });
  it("needs only the database with the local disk store, and never in production", async () => {
    const { requireRuntimeEnv } = await import("./env");
    const db = "postgres://u:p@localhost:5432/db";
    expect(() => requireRuntimeEnv(parseWorkerEnv({ ARTIFACT_STORE_DIR: "/tmp/a", DATABASE_DIRECT_URL: db }))).not.toThrow();
    expect(() => requireRuntimeEnv(parseWorkerEnv({ ARTIFACT_STORE_DIR: "/tmp/a" }))).toThrow(/DATABASE_DIRECT_URL/);
    expect(() =>
      requireRuntimeEnv(parseWorkerEnv({ ARTIFACT_STORE_DIR: "/tmp/a", DATABASE_DIRECT_URL: db, NODE_ENV: "production" })),
    ).toThrow(/development only/);
  });
  it("applies hosted limits, with overrides for on-demand only", async () => {
    const { hostedLimits } = await import("./env");
    const env = parseWorkerEnv({ LIMITS_TARBALL_MB: "50" });
    expect(hostedLimits(env, false)).toMatchObject({ tarballBytes: 50 * 2 ** 20, files: 50_000, timeMs: 180_000 });
    expect(hostedLimits(env, true)).toMatchObject({ tarballBytes: 500 * 2 ** 20, files: 150_000, memoryMb: 3072 });
  });
});

import { readdir } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ENGINE_COMPAT, validateGraph } from "@repomind/core";
import {
  claim,
  ensureRepository,
  ensureSnapshotRow,
  getJob,
  getRepositoryById,
  getSnapshotById,
  requeueStale,
  upsertRepositoryFromGitHub,
} from "@repomind/db";
import { describeDb, useTestDatabase } from "@repomind/db/testing";
import { createArtifactStore, storageConfigFromEnv } from "@repomind/storage";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { analyzerChild, fakeGitHub, projectTarball, silentLog, testStore } from "../../test/helpers";
import { makeTarGz } from "../../test/tarball";
import { hostedLimits, parseWorkerEnv } from "../env";
import { Worker } from "../runtime/worker";
import { snapshotHandler } from "./snapshot";

/**
 * RM-0506: a repository through the whole pipeline (download → extract → child analyzer → validate
 * → upload → ready), and the S05 exit-criteria error codes. GitHub is faked; storage is MinIO when
 * TEST_S3_ENDPOINT is set, in memory otherwise.
 */

const SHA = (n: number) => n.toString(16).padStart(40, "0");
const until = async (check: () => Promise<boolean>, ms = 60_000) => {
  const t0 = Date.now();
  while (!(await check())) {
    if (Date.now() - t0 > ms) throw new Error("timed out waiting");
    await sleep(50);
  }
};

describeDb("snapshot job end to end (Postgres)", () => {
  const t = useTestDatabase();
  let workDir: string;
  const memory = testStore();
  const store = process.env.TEST_S3_ENDPOINT
    ? createArtifactStore(
        storageConfigFromEnv({
          R2_ENDPOINT: process.env.TEST_S3_ENDPOINT,
          R2_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID ?? "repomind",
          R2_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "repomind-dev-secret",
          R2_PUBLIC_BUCKET: "repomind-dev-public",
          R2_PRIVATE_BUCKET: "repomind-dev-private",
          ARTIFACT_PUBLIC_BASE_URL: `${process.env.TEST_S3_ENDPOINT}/repomind-dev-public`,
          R2_REGION: "us-east-1",
        }),
      )
    : memory;

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "repomind-work-"));
    if (process.env.TEST_S3_ENDPOINT) {
      const { CreateBucketCommand } = await import("@aws-sdk/client-s3");
      const { createS3Client } = await import("@repomind/storage");
      const s3 = createS3Client(storageConfigFromEnv({ R2_ENDPOINT: process.env.TEST_S3_ENDPOINT, R2_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID ?? "repomind", R2_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "repomind-dev-secret", R2_PUBLIC_BUCKET: "x", R2_PRIVATE_BUCKET: "y", ARTIFACT_PUBLIC_BASE_URL: "http://x", R2_REGION: "us-east-1" }));
      for (const b of ["repomind-dev-public", "repomind-dev-private"]) await s3.send(new CreateBucketCommand({ Bucket: b })).catch(() => undefined);
    }
  });
  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  async function runOne(input: {
    owner: string;
    name: string;
    sha: string;
    tarball: Buffer | number;
    private?: boolean;
    installationId?: number;
    tarballBytes?: number;
  }) {
    const { db } = t.handle;
    const repo = input.private
      ? await upsertRepositoryFromGitHub(db, {
          githubRepoId: Math.floor(Math.random() * 1e9),
          owner: input.owner,
          name: input.name,
          isPrivate: true,
          defaultBranch: "main",
          description: null,
          stars: 0,
          primaryLanguage: null,
          topics: [],
          archived: false,
          pushedAt: null,
        })
      : await ensureRepository(db, input.owner, input.name);
    const s = await ensureSnapshotRow(db, {
      repositoryId: repo.id,
      commitSha: input.sha,
      compat: ENGINE_COMPAT,
      reason: "view",
      ...(input.installationId ? { installationId: input.installationId } : {}),
    });
    if (s.state !== "pending") throw new Error(`expected pending, got ${s.state}`);
    const gh = fakeGitHub({ [`/${input.owner}/${input.name}/`]: input.tarball });
    const env = parseWorkerEnv({});
    const limits = (featured: boolean) => ({ ...hostedLimits(env, featured), ...(input.tarballBytes ? { tarballBytes: input.tarballBytes } : {}) });
    const worker = new Worker({
      db,
      workerId: "w-e2e",
      concurrency: 1,
      log: silentLog,
      pollMs: 50,
      handlers: {
        snapshot: snapshotHandler({
          db,
          store,
          workDir,
          limits,
          fetch: gh.fetch,
          site: { url: "https://repomind.test", secret: "s".repeat(32) },
          analyzerChild,
          log: silentLog,
        }),
      },
    });
    await worker.start();
    try {
      await until(async () => {
        const j = (await getJob(db, s.job.id))!;
        // Done, or failed and waiting for a retry.
        return j.status === "succeeded" || j.status === "failed" || (j.status === "queued" && j.errorCode !== null);
      });
    } finally {
      await worker.stop();
    }
    return { repo, snapshotId: s.snapshot.id, jobId: s.job.id, gh, snapshot: (await getSnapshotById(db, s.snapshot.id))!, job: (await getJob(db, s.job.id))! };
  }

  it("maps a repository: ready snapshot, stats, latest pointer, stored graph, revalidation", async () => {
    const r = await runOne({ owner: "acme", name: "widgets", sha: SHA(1), tarball: projectTarball() });
    expect(r.job).toMatchObject({ status: "succeeded", attempts: 1 });
    expect(r.snapshot).toMatchObject({ status: "ready", engineCompat: ENGINE_COMPAT, errorCode: null });
    expect(r.snapshot.stats).toMatchObject({ sourceFiles: 3, edges: 3, packages: 1, entryPointPaths: ["src/index.ts"] });
    expect(r.snapshot.stats!.hotspots[0]).toEqual({ path: "src/lib/b.ts", fanIn: 2 });
    expect(r.snapshot.commitDate?.toISOString()).toBe("2026-03-04T05:06:07.000Z");
    expect(r.snapshot.artifactKey).toBe(`g/${ENGINE_COMPAT}/r${r.repo.id}/${SHA(1)}.json`);
    expect((await getRepositoryById(t.handle.db, r.repo.id))!.latestSnapshotId).toBe(r.snapshotId);

    const graph = validateGraph(await store.getGraph(r.snapshot.artifactKey!, "public"));
    expect(graph.source).toMatchObject({ kind: "github", owner: "acme", repo: "widgets", commitSha: SHA(1) });
    expect(r.gh.requests[0]!.url).toBe(`https://codeload.github.com/acme/widgets/tar.gz/${SHA(1)}`);
    expect(r.gh.revalidations).toEqual([{ auth: `Bearer ${"s".repeat(32)}`, body: { repositoryId: r.repo.id, owner: "acme", name: "widgets", featured: false } }]);
    expect(await readdir(workDir)).toEqual([]); // step 10: cleaned up
  }, 90_000);

  it("is idempotent: a re-run on a ready snapshot completes at once", async () => {
    const { db } = t.handle;
    const r = await runOne({ owner: "acme", name: "again", sha: SHA(2), tarball: projectTarball() });
    await db.execute(sql`update jobs set status = 'queued', locked_by = null where id = ${r.jobId}`);
    const worker = new Worker({
      db,
      workerId: "w2",
      concurrency: 1,
      log: silentLog,
      pollMs: 50,
      handlers: { snapshot: snapshotHandler({ db, store, workDir, limits: () => hostedLimits(parseWorkerEnv({}), false), fetch: fakeGitHub({}).fetch, log: silentLog }) },
    });
    await worker.start();
    await until(async () => (await getJob(db, r.jobId))!.status === "succeeded");
    await worker.stop();
    expect((await getJob(db, r.jobId))!.result).toEqual({ skipped: "already ready" });
  }, 90_000);

  it("survives hostile entries: traversal and links are dropped, the map is still made", async () => {
    const top = "acme-evil-0123456";
    const r = await runOne({
      owner: "acme",
      name: "evil",
      sha: SHA(3),
      tarball: projectTarball(top, [
        { path: `${top}/../../../../tmp/repomind-pwned.txt`, body: "x" },
        { path: `${top}/passwd`, type: "symlink", linkpath: "/etc/passwd" },
        { path: `${top}/src/hard.ts`, type: "hardlink", linkpath: "/etc/passwd" },
      ]),
    });
    expect(r.snapshot.status).toBe("ready");
    const graph = await store.getGraph(r.snapshot.artifactKey!, "public");
    expect(graph.files.map((f) => f.path)).not.toContain("passwd");
    expect(graph.files.map((f) => f.path)).not.toContain("src/hard.ts");
  }, 90_000);

  it.each([
    ["a too-large repo", "REPO_TOO_LARGE", { tarball: projectTarball(), tarballBytes: 100 }],
    ["an empty repo", "REPO_EMPTY", { tarball: makeTarGz([{ path: "acme-empty-0/", type: "dir" }]) }],
    ["a repo with no JS/TS", "LANGUAGE_UNSUPPORTED", { tarball: makeTarGz([{ path: "x-0/main.go", body: "package main" }, { path: "x-0/README.md", body: "# hi" }]) }],
    ["a missing repo", "REPO_NOT_FOUND", { tarball: 404 }],
    ["a private repo without the app", "REPO_PRIVATE", { tarball: projectTarball(), private: true }],
    ["a corrupt tarball", "ANALYSIS_FAILED", { tarball: Buffer.from("garbage") }],
  ] as const)("reports %s as %s", async (_label, code, input) => {
    const name = `case-${code.toLowerCase()}`;
    const r = await runOne({ owner: "bad", name, sha: SHA(100 + name.length), ...input });
    expect(r.job.errorCode).toBe(code);
    if (code === "ANALYSIS_FAILED") {
      // Retryable: the job goes back to the queue and the snapshot shows as pending.
      expect(r.job.status).toBe("queued");
      expect(r.snapshot.status).toBe("queued");
    } else {
      expect(r.job.status).toBe("failed");
      expect(r.snapshot).toMatchObject({ status: "failed", errorCode: code });
    }
    expect(await readdir(workDir)).toEqual([]);
  }, 90_000);

  it("finishes a job whose worker died mid-way, after the stale requeue", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "acme", "crash");
    const s = await ensureSnapshotRow(db, { repositoryId: repo.id, commitSha: SHA(9), compat: ENGINE_COMPAT, reason: "view" });
    // A worker claims it and dies: no heartbeat for minutes.
    const dead = await claim(db, "dead-worker", ["snapshot"]);
    expect(dead?.id).toBe(s.state === "pending" ? s.job.id : "");
    await db.execute(sql`update jobs set heartbeat_at = now() - interval '5 minutes' where id = ${dead!.id}`);
    expect(await requeueStale(db, 120)).toEqual({ requeued: 1, failed: 0 });

    const worker = new Worker({
      db,
      workerId: "w-restarted",
      concurrency: 1,
      log: silentLog,
      pollMs: 50,
      handlers: {
        snapshot: snapshotHandler({ db, store, workDir, limits: () => hostedLimits(parseWorkerEnv({}), false), fetch: fakeGitHub({ "/acme/crash/": projectTarball() }).fetch, analyzerChild, log: silentLog }),
      },
    });
    await worker.start();
    await until(async () => (await getJob(db, dead!.id))!.status === "succeeded");
    await worker.stop();
    expect((await getJob(db, dead!.id))!.attempts).toBe(2);
    expect((await getSnapshotById(db, (dead!.payload as { snapshotId: string }).snapshotId))!.status).toBe("ready");
  }, 90_000);
});

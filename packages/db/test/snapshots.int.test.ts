import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createDb } from "../src/client";
import { getJob } from "../src/queue";
import {
  claimHeadCheck,
  ensureRepository,
  expireRepositoryMetadata,
  getRef,
  getRepositoryByFullName,
  getRepositoryById,
  getStoredRef,
  putRef,
  REF_TTL_BRANCH_MS,
  setRepositoryHead,
  upsertRepositoryFromGitHub,
  type GitHubRepositoryMeta,
} from "../src/repositories";
import {
  ensureSnapshotRow,
  getLatestReadySnapshot,
  markSnapshotFailed,
  markSnapshotReady,
  markSnapshotRunning,
  setLatestSnapshot,
  type SnapshotArtifact,
} from "../src/snapshots";
import { describeDb, sha, useTestDatabase } from "./db";

/** RM-0404 exit criteria: one snapshot and one job under a thundering herd; the forward-only rule. */

const artifact = (commitDate: Date | null = null): SnapshotArtifact => ({
  stats: {
    files: 1,
    sourceFiles: 1,
    edges: 0,
    packages: 0,
    cycles: 0,
    entryPoints: 1,
    loc: 10,
    languages: { ts: 1 },
    frameworks: [],
    truncated: false,
    hotspots: [],
    entryPointPaths: ["index.ts"],
  },
  artifactKey: "g/2/1/x.json",
  artifactBytes: 100,
  artifactSha256: "0".repeat(64),
  engineVersion: "0.0.0",
  commitDate,
});

const meta = (over: Partial<GitHubRepositoryMeta> = {}): GitHubRepositoryMeta => ({
  githubRepoId: 1,
  owner: "acme",
  name: "widgets",
  isPrivate: false,
  defaultBranch: "main",
  description: null,
  stars: 1,
  primaryLanguage: "TypeScript",
  topics: [],
  archived: false,
  pushedAt: null,
  ...over,
});

describeDb("snapshots and repositories (Postgres)", () => {
  const t = useTestDatabase();

  it("lets one of many concurrent head checks through per window (RM-0902)", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "embed", "checks");
    const window = 10 * 60 * 1000;
    const at = new Date("2026-12-15T12:00:00Z");
    const claim = (now: Date) => Promise.all(Array.from({ length: 10 }, () => claimHeadCheck(db, repo.id, window, now)));
    expect((await claim(at)).filter(Boolean)).toHaveLength(1);
    expect((await claim(new Date(at.getTime() + window - 1))).filter(Boolean)).toHaveLength(0);
    expect((await claim(new Date(at.getTime() + window))).filter(Boolean)).toHaveLength(1);
  });

  it("returns stored refs past their cache time, and expires metadata", async () => {
    const { db } = t.handle;
    const repo = await upsertRepositoryFromGitHub(db, meta({ githubRepoId: 902, owner: "embed", name: "refs" }));
    await putRef(db, repo.id, "dev", sha("dev"));
    const later = new Date(Date.now() + 86_400_000);
    expect(await getRef(db, repo.id, "dev", later)).toBeNull();
    expect((await getStoredRef(db, repo.id, "dev"))?.commitSha).toBe(sha("dev"));
    expect(await getStoredRef(db, repo.id, "none")).toBeNull();
    await expireRepositoryMetadata(db, repo.id);
    expect((await getRepositoryById(db, repo.id))?.metadataSyncedAt).toBeNull();
  });

  it("creates one snapshot and one job for 20 concurrent requests", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "herd", "repo");
    const handles = Array.from({ length: 4 }, () => createDb({ url: t.url, mode: "direct", max: 5 }));
    try {
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          ensureSnapshotRow(handles[i % 4]!.db, { repositoryId: repo.id, commitSha: sha("herd"), compat: 2, reason: "view" }),
        ),
      );
      expect(new Set(results.map((r) => r.snapshot.id)).size).toBe(1);
      expect(results.filter((r) => r.state === "pending" && r.created)).toHaveLength(1);
      const jobIds = new Set(results.map((r) => (r.state === "pending" ? r.job.id : null)));
      expect(jobIds.size).toBe(1);
      const [counts] = [
        ...((await db.execute(sql`
          select (select count(*)::int from snapshots where repository_id = ${repo.id}) as snapshots,
                 (select count(*)::int from jobs where dedupe_key = ${`snapshot:${results[0]!.snapshot.id}`}) as jobs`)) as unknown as Array<{
          snapshots: number;
          jobs: number;
        }>),
      ];
      expect(counts).toEqual({ snapshots: 1, jobs: 1 });
    } finally {
      await Promise.all(handles.map((h) => h.close()));
    }
  }, 60_000);

  it("returns ready snapshots as is, and honours the permanent-failure cool-down", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "states", "repo");
    const input = { repositoryId: repo.id, commitSha: sha("states"), compat: 2, reason: "view" as const };

    const first = await ensureSnapshotRow(db, input);
    expect(first.state).toBe("pending");
    expect(await markSnapshotRunning(db, first.snapshot.id)).toBe("running");
    await markSnapshotFailed(db, first.snapshot.id, "REPO_TOO_LARGE", "too big");

    expect((await ensureSnapshotRow(db, input)).state).toBe("failed");
    const eightDays = new Date(Date.now() + 8 * 24 * 3600 * 1000);
    const retried = await ensureSnapshotRow(db, { ...input, now: eightDays });
    expect(retried.state).toBe("pending");
    expect(retried.snapshot.status).toBe("queued");
    expect(retried.snapshot.errorCode).toBeNull();

    // A temporary failure is retried straight away.
    await markSnapshotFailed(db, first.snapshot.id, "GITHUB_UNAVAILABLE", "503");
    expect((await ensureSnapshotRow(db, input)).state).toBe("pending");

    await markSnapshotReady(db, first.snapshot.id, artifact());
    const ready = await ensureSnapshotRow(db, input);
    expect(ready.state).toBe("ready");
    expect(await markSnapshotRunning(db, first.snapshot.id)).toBe("ready");
    expect(await markSnapshotRunning(db, "00000000-0000-4000-8000-000000000000")).toBe("missing");
    // A late failure never un-readies a snapshot.
    await markSnapshotFailed(db, first.snapshot.id, "INTERNAL", "late");
    expect((await ensureSnapshotRow(db, input)).state).toBe("ready");
  });

  it("only moves latest_snapshot_id forward", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "forward", "repo");
    const ready = async (commit: string, compat: number, date: Date | null) => {
      const r = await ensureSnapshotRow(db, { repositoryId: repo.id, commitSha: commit, compat, reason: "view" });
      await markSnapshotReady(db, r.snapshot.id, artifact(date));
      return r.snapshot.id;
    };
    const latest = async () => (await getLatestReadySnapshot(db, repo.id))?.id;

    const old = await ready(sha("old"), 2, new Date("2026-01-01"));
    expect(await setLatestSnapshot(db, repo.id, old)).toBe(true); // nothing yet

    const newer = await ready(sha("new"), 2, new Date("2026-02-01"));
    expect(await setLatestSnapshot(db, repo.id, newer)).toBe(true); // newer commit date
    expect(await setLatestSnapshot(db, repo.id, old)).toBe(false); // older one finishing late
    expect(await latest()).toBe(newer);

    const recompute = await ready(sha("new"), 3, new Date("2026-02-01"));
    expect(await setLatestSnapshot(db, repo.id, recompute)).toBe(true); // same commit, newer compat
    expect(await setLatestSnapshot(db, repo.id, newer)).toBe(false); // same commit, older compat

    // A force-push: the head moves to a commit dated earlier. The head always wins.
    const rewritten = await ready(sha("rewritten"), 3, new Date("2025-12-01"));
    await setRepositoryHead(db, repo.id, sha("rewritten"));
    expect(await setLatestSnapshot(db, repo.id, rewritten)).toBe(true);
    // ...and then a newer-dated non-head commit can't displace the head.
    const branch = await ready(sha("branch"), 3, new Date("2026-03-01"));
    expect(await setLatestSnapshot(db, repo.id, branch)).toBe(false);
    expect(await latest()).toBe(rewritten);

    // Snapshots that aren't ready are never pointed at.
    const pending = await ensureSnapshotRow(db, { repositoryId: repo.id, commitSha: sha("pending"), compat: 3, reason: "view" });
    expect(await setLatestSnapshot(db, repo.id, pending.snapshot.id)).toBe(false);
  });

  it("adopts placeholder rows and follows renames by GitHub id", async () => {
    const { db } = t.handle;
    const placeholder = await ensureRepository(db, "Acme", "Widgets");
    const adopted = await upsertRepositoryFromGitHub(db, meta());
    expect(adopted.id).toBe(placeholder.id);
    expect(adopted.githubRepoId).toBe(1);

    const renamed = await upsertRepositoryFromGitHub(db, meta({ name: "gadgets" }));
    expect(renamed.id).toBe(placeholder.id);
    expect(await getRepositoryByFullName(db, "ACME", "gadgets")).toMatchObject({ id: placeholder.id });
    expect(await getRepositoryByFullName(db, "acme", "widgets")).toBeNull();

    // A new repo takes the old name; then the original is renamed back onto it.
    const other = await upsertRepositoryFromGitHub(db, meta({ githubRepoId: 2 }));
    expect(other.id).not.toBe(placeholder.id);
    const back = await upsertRepositoryFromGitHub(db, meta({ name: "widgets" }));
    expect(back.id).toBe(placeholder.id);
    const moved = await db.execute(sql`select name from repositories where github_repo_id = 2`);
    expect([...(moved as unknown as Array<{ name: string }>)][0]!.name).toBe("widgets#moved-2");
  });

  it("caches refs with a TTL", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "refs", "repo");
    await putRef(db, repo.id, "main", sha("main1"));
    expect((await getRef(db, repo.id, "main"))!.commitSha).toBe(sha("main1"));
    const later = new Date(Date.now() + REF_TTL_BRANCH_MS + 1000);
    expect(await getRef(db, repo.id, "main", later)).toBeNull();
    await putRef(db, repo.id, "main", sha("main2"));
    expect((await getRef(db, repo.id, "main"))!.commitSha).toBe(sha("main2"));
    await putRef(db, repo.id, sha("pinned"), sha("pinned"));
    expect(await getRef(db, repo.id, sha("pinned"), new Date(Date.now() + 1e12))).not.toBeNull();
  });

  it("keeps the job payload consistent with the snapshot", async () => {
    const { db } = t.handle;
    const repo = await ensureRepository(db, "payload", "repo");
    const r = await ensureSnapshotRow(db, {
      repositoryId: repo.id,
      commitSha: sha("payload"),
      compat: 2,
      reason: "push",
      priority: 60,
      installationId: 7,
    });
    if (r.state !== "pending") throw new Error("expected pending");
    const job = (await getJob(db, r.job.id))!;
    expect(job.priority).toBe(60);
    expect(job.payload).toMatchObject({ snapshotId: r.snapshot.id, commitSha: sha("payload"), reason: "push", installationId: 7 });
  });
});

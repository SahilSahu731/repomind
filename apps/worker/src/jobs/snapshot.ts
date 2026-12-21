import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { createIndex, ENGINE_COMPAT, ENGINE_VERSION, ENTRY_REASONS, hotspots, validateGraph, type RepoGraph } from "@repomind/core";
import {
  complete,
  getRepositoryById,
  markSnapshotFailed,
  markSnapshotQueued,
  markSnapshotReady,
  markSnapshotRunning,
  setLatestSnapshot,
  setSnapshotPinned,
  type Db,
  type SnapshotStats,
} from "@repomind/db";
import type { InstallationTokenProvider } from "@repomind/github/server";
import { tarballUrl } from "@repomind/github/server";
import { graphArtifactKey, type ArtifactStore } from "@repomind/storage";
import type { Logger } from "pino";
import { runAnalyzer, type AnalyzerResult, type RunAnalyzerOptions } from "../analyzer/run";
import type { HostedLimits } from "../env";
import { downloadTarball } from "../pipeline/download";
import { extractTarball } from "../pipeline/extract";
import { JobError } from "../runtime/errors";
import type { Handler } from "../runtime/worker";
import { LockLostError, toJobError } from "./mapError";
import { captureFinished } from "../analytics";

/** The `snapshot` job, end to end (05 §7.2, RM-0506). */

export interface SnapshotDeps {
  db: Db;
  store: ArtifactStore;
  workDir: string;
  limits: (featured: boolean) => HostedLimits;
  tokens?: InstallationTokenProvider;
  /** Revalidation of the web app's cache (step 9). */
  site?: { url: string; secret: string };
  fetch?: typeof fetch;
  analyzer?: (o: RunAnalyzerOptions) => Promise<AnalyzerResult>;
  /** Overrides for the analyzer child (tests). */
  analyzerChild?: Pick<RunAnalyzerOptions, "childPath" | "execArgv">;
  log: Logger;
}

/** `snapshots.stats`: the summary plus the top hotspots and entry points (RM-0506). */
export function buildStats(graph: RepoGraph): SnapshotStats {
  const ix = createIndex(graph);
  return {
    ...graph.summary,
    languages: { ...graph.summary.languages } as Record<string, number>,
    hotspots: hotspots(ix, 10).map((h) => ({ path: graph.files[h.file]!.path, fanIn: h.fanIn })),
    // Source files before tests, stories and config; then the strongest reason (package main
    // before "nothing imports it"); then by path.
    entryPointPaths: graph.entryPoints
      .map((e) => ({
        path: graph.files[e.file]!.path,
        rank: Math.min(...e.reasons.map((r) => ENTRY_REASONS.indexOf(r))),
        test: graph.files[e.file]!.kind !== "source",
      }))
      .sort((a, b) => Number(a.test) - Number(b.test) || a.rank - b.rank || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      .slice(0, 20)
      .map((e) => e.path),
  };
}

async function withRetries<T>(attempts: number, fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
}

export async function revalidate(site: { url: string; secret: string } | undefined, body: Record<string, unknown>, log: Logger, doFetch: typeof fetch = fetch): Promise<void> {
  if (!site) return;
  try {
    const res = await doFetch(`${site.url.replace(/\/+$/, "")}/api/internal/revalidate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${site.secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) log.warn({ status: res.status }, "revalidate failed");
  } catch (error) {
    log.warn({ err: error }, "revalidate failed");
  }
}

export function snapshotHandler(deps: SnapshotDeps): Handler<"snapshot"> {
  return async (ctx) => {
    const { db } = deps;
    const p = ctx.job.payload;
    const jobDir = join(deps.workDir, ctx.job.id);
    const log = ctx.log.child({ snapshot_id: p.snapshotId, commit: p.commitSha.slice(0, 12) });
    const startedAt = Date.now();
    let repoInfo: { owner: string; name: string; isPrivate: boolean } | null = null;
    try {
      // 1. Mark running; a ready snapshot means a duplicate or re-run: nothing to do.
      const state = await markSnapshotRunning(db, p.snapshotId);
      if (state === "ready") return { result: { skipped: "already ready" } };
      if (state === "missing") throw new JobError("INTERNAL", "Snapshot row is missing", { permanent: true });

      // 2. Repository, and a token if it's private.
      const repo = await getRepositoryById(db, p.repositoryId);
      if (!repo) throw new JobError("INTERNAL", "Repository row is missing", { permanent: true });
      repoInfo = { owner: repo.owner, name: repo.name, isPrivate: repo.isPrivate };
      ctx.log.setBindings({ repo: repo.isPrivate ? repo.id : `${repo.owner}/${repo.name}` });
      if (repo.blockedReason) throw new JobError("REPO_BLOCKED", "Repository is blocked", { permanent: true });
      let token: string | undefined;
      if (repo.isPrivate) {
        if (!p.installationId || !deps.tokens) throw new JobError("REPO_PRIVATE", "Private repository without an installation", { permanent: true });
        token = await deps.tokens.getToken(p.installationId).catch((error: unknown) => {
          throw new JobError("REPO_PRIVATE", `No installation token: ${(error as Error).message}`, { permanent: true });
        });
      }
      const limits = deps.limits(repo.featuredRank !== null);

      // 3. Download.
      ctx.progress({ step: "downloading" });
      const tgz = join(jobDir, "src.tgz");
      const dl = await downloadTarball({
        url: tarballUrl({ owner: repo.owner, repo: repo.name, commitSha: p.commitSha, private: repo.isPrivate }),
        dest: tgz,
        maxBytes: limits.tarballBytes,
        ...(token ? { token } : {}),
        timeoutMs: 60_000,
        signal: ctx.signal,
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      });

      // 4. Extract.
      ctx.progress({ step: "extracting" });
      const srcDir = join(jobDir, "src");
      const extractSignal = AbortSignal.any([ctx.signal, AbortSignal.timeout(60_000)]);
      const extracted = await extractTarball({ file: tgz, cwd: srcDir, limits: { maxFiles: limits.files }, signal: extractSignal }).catch(
        (error: unknown) => {
          if (extractSignal.aborted && !ctx.signal.aborted)
            throw new JobError("REPO_TOO_LARGE", "Extraction took longer than 60 s", { permanent: true });
          throw error;
        },
      );
      await rm(tgz, { force: true });
      if (extracted.files === 0) throw new JobError("REPO_EMPTY", "The repository has no files", { permanent: true });

      // 5. Analyze in the child.
      const analyzed = await (deps.analyzer ?? runAnalyzer)({
        root: srcDir,
        graphPath: join(jobDir, "graph.json"),
        limits: { maxFiles: limits.files, maxSourceFiles: limits.sourceFiles, timeoutMs: limits.timeMs },
        source: {
          owner: repo.owner,
          repo: repo.name,
          commitSha: p.commitSha,
          ...(repo.githubRepoId !== null ? { githubRepoId: repo.githubRepoId } : {}),
        },
        // The engine stops itself at the limit; the kill is the backstop.
        timeoutMs: limits.timeMs + 15_000,
        memoryMb: limits.memoryMb,
        onProgress: (m) => ctx.progress({ step: m.step, done: m.done, total: m.total }),
        signal: ctx.signal,
        ...deps.analyzerChild,
      });

      // 6. Validate, gzip, hash.
      const json = await readFile(analyzed.graphPath, "utf8");
      let graph: RepoGraph;
      try {
        graph = validateGraph(JSON.parse(json));
      } catch (error) {
        throw new JobError("ANALYSIS_FAILED", `Invalid graph: ${(error as Error).message.slice(0, 300)}`);
      }
      const gz = gzipSync(json, { level: 9 });
      const sha256 = createHash("sha256").update(gz).digest("hex");

      // 7. Upload (3 tries).
      ctx.progress({ step: "uploading" });
      const key = graphArtifactKey({ compat: ENGINE_COMPAT, githubRepoId: repo.githubRepoId, repositoryId: repo.id, commitSha: p.commitSha });
      await withRetries(3, () =>
        deps.store.putGraph(key, gz, { visibility: repo.isPrivate ? "private" : "public", sha256, engineVersion: ENGINE_VERSION }),
      ).catch((error: unknown) => {
        const e = error as Error & { code?: string };
        throw new JobError("UPSTREAM_UNAVAILABLE", `Upload failed: ${e.message || e.code || e.name}`);
      });

      // 8. Ready + latest + complete, together.
      const moved = await db.transaction(async (tx) => {
        await markSnapshotReady(tx, p.snapshotId, {
          stats: buildStats(graph),
          artifactKey: key,
          artifactBytes: gz.length,
          artifactSha256: sha256,
          engineVersion: ENGINE_VERSION,
          commitDate: extracted.commitDate,
        });
        if (repo.featuredRank !== null) await setSnapshotPinned(tx, p.snapshotId, true);
        const latest = await setLatestSnapshot(tx, repo.id, p.snapshotId);
        const ok = await complete(tx, ctx.job.id, ctx.workerId, { artifactKey: key, bytes: gz.length, tarballBytes: dl.bytes, files: graph.summary.files });
        if (!ok) throw new LockLostError();
        return latest;
      });
      log.info({ files: graph.summary.files, edges: graph.summary.edges, bytes: gz.length, moved_latest: moved, skipped: extracted.skipped.length }, "snapshot ready");
      captureFinished(repoInfo, { status: "ready", files: graph.summary.files, ms: Date.now() - startedAt });

      // 9. Tell the web app (log only on failure).
      await revalidate(deps.site, { repositoryId: repo.id, owner: repo.owner, name: repo.name, featured: repo.featuredRank !== null }, log, deps.fetch);
      return { completed: true };
    } catch (raw) {
      const error = toJobError(raw);
      if (!(error instanceof LockLostError) && !ctx.signal.aborted) {
        const final = error.permanent || ctx.job.attempts >= ctx.job.maxAttempts;
        if (final && repoInfo) captureFinished(repoInfo, { status: "failed", code: error.code, ms: Date.now() - startedAt });
        await (final ? markSnapshotFailed(db, p.snapshotId, error.code, error.message) : markSnapshotQueued(db, p.snapshotId)).catch(
          (e: unknown) => log.error({ err: e }, "couldn't record the snapshot failure"),
        );
      }
      throw error;
    } finally {
      // 10. Always clean up.
      await rm(jobDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    }
  };
}

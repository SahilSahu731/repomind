import { CodedError, type EnsureSnapshotInput, type EnsureSnapshotResult, type Job, type Repository, type Snapshot } from "@repomind/db";
import { isValidOwner, isValidRepo } from "@repomind/github";
import { GitHubError, type GitHubRepository, type ResolvedRef } from "@repomind/github/server";
import { toJobView, toSnapshotView, type JobView, type SnapshotView } from "./views";

/**
 * Public API v1 logic (05 §9, 04 §3.2), independent of HTTP and of the database driver so it can
 * be tested with fakes. Every value that reaches GitHub has passed the checks here (07 T6).
 */

export interface ApiStore {
  findRepository(owner: string, name: string): Promise<Repository | null>;
  getRepositoryById(id: string): Promise<Repository | null>;
  saveRepositoryMeta(meta: GitHubRepository, adoptId?: string): Promise<Repository>;
  getCachedRef(repositoryId: string, ref: string): Promise<string | null>;
  putRef(repositoryId: string, ref: string, commitSha: string): Promise<void>;
  getSnapshot(repositoryId: string, commitSha: string, compat: number): Promise<Snapshot | null>;
  getLatestReady(repositoryId: string): Promise<Snapshot | null>;
  getSnapshotById(id: string): Promise<Snapshot | null>;
  ensureSnapshotRow(input: EnsureSnapshotInput): Promise<EnsureSnapshotResult>;
  getJob(id: string): Promise<Job | null>;
  getActiveSnapshotJob(snapshotId: string): Promise<Job | null>;
  queuePosition(jobId: string): Promise<number | null>;
}

export interface ApiGitHub {
  resolveRef(owner: string, repo: string, ref: string): Promise<ResolvedRef>;
  getRepository(owner: string, repo: string): Promise<GitHubRepository>;
}

export interface ApiDeps {
  store: ApiStore;
  github: ApiGitHub;
  compat: number;
  analysisEnabled: boolean;
  /** CDN URL for public snapshots, the API's `/graph` path for private ones; null if storage isn't set up. */
  graphUrl(snapshot: Snapshot, repository: Repository): string | null;
  now?: () => Date;
}

export interface RepoStatus {
  repository: {
    owner: string;
    name: string;
    fullName: string;
    isPrivate: boolean;
    defaultBranch: string | null;
    description: string | null;
    stars: number | null;
    archived: boolean;
  };
  ref: string;
  commitSha: string;
  snapshot: SnapshotView | null;
  latestReady: SnapshotView | null;
  job: JobView | null;
}

export const METADATA_TTL_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertRepoParams(owner: string, repo: string): void {
  if (!isValidOwner(owner) || !isValidRepo(repo)) throw new CodedError("INVALID_REPO_URL");
}

export function assertId(id: string): void {
  if (!UUID.test(id)) throw new CodedError("NOT_FOUND");
}

/** A branch, tag, or SHA as git allows it (no control chars, spaces, `..`, `~^:?*[\`). */
export function parseRef(raw: string | null | undefined): string {
  if (raw == null || raw === "") return "";
  const ok =
    raw.length <= 255 &&
    /^[^\x00-\x20\x7f~^:?*[\\]+$/.test(raw) &&
    !raw.includes("..") &&
    !raw.startsWith("/") &&
    !raw.endsWith("/") &&
    !raw.endsWith(".lock") &&
    !raw.includes("//") &&
    !raw.includes("@{");
  if (!ok) throw new CodedError("INVALID_INPUT", "That isn't a valid branch, tag, or commit.");
  return raw;
}

/** Metadata from the database, synced inline when missing or older than a day (RM-0503). */
export async function loadRepository(deps: ApiDeps, owner: string, name: string): Promise<Repository> {
  let row = await deps.store.findRepository(owner, name);
  if (row?.blockedReason) throw new CodedError("REPO_BLOCKED");
  const now = (deps.now?.() ?? new Date()).getTime();
  const fresh = row?.githubRepoId != null && row.metadataSyncedAt != null && now - row.metadataSyncedAt.getTime() < METADATA_TTL_MS;
  if (!fresh) {
    try {
      row = await deps.store.saveRepositoryMeta(await deps.github.getRepository(owner, name), row?.id);
    } catch (error) {
      // GitHub is down or rate-limited: stale metadata is better than none.
      const missing = error instanceof GitHubError && error.code === "REPO_NOT_FOUND";
      if (missing || row?.githubRepoId == null) throw error;
    }
  }
  if (!row) throw new CodedError("REPO_NOT_FOUND");
  if (row.blockedReason) throw new CodedError("REPO_BLOCKED");
  // Members of private repositories get access in S07; until then they aren't served.
  if (row.isPrivate) throw new CodedError("REPO_PRIVATE");
  return row;
}

async function resolveCommit(deps: ApiDeps, repo: Repository, ref: string): Promise<{ ref: string; commitSha: string }> {
  const key = ref || "HEAD";
  const cached = await deps.store.getCachedRef(repo.id, key);
  if (cached) return { ref: ref || (repo.defaultBranch ?? "HEAD"), commitSha: cached };
  const resolved = await deps.github.resolveRef(repo.owner, repo.name, ref);
  if (resolved.path) throw new CodedError("REF_NOT_FOUND");
  await deps.store.putRef(repo.id, key, resolved.commitSha);
  return { ref: ref || (resolved.defaultBranch ?? repo.defaultBranch ?? "HEAD"), commitSha: resolved.commitSha };
}

const view = (deps: ApiDeps, s: Snapshot | null, repo: Repository) => (s ? toSnapshotView(s, deps.graphUrl(s, repo)) : null);

async function jobView(deps: ApiDeps, job: Job | null): Promise<JobView | null> {
  if (!job) return null;
  return toJobView(job, job.status === "queued" ? await deps.store.queuePosition(job.id) : null);
}

function repoInfo(r: Repository): RepoStatus["repository"] {
  return {
    owner: r.owner,
    name: r.name,
    fullName: `${r.owner}/${r.name}`,
    isPrivate: r.isPrivate,
    defaultBranch: r.defaultBranch,
    description: r.description,
    stars: r.stars,
    archived: r.archived,
  };
}

/** `GET /repos/{owner}/{repo}?ref=` */
export async function getRepoStatus(deps: ApiDeps, owner: string, name: string, rawRef?: string | null): Promise<RepoStatus> {
  assertRepoParams(owner, name);
  const ref = parseRef(rawRef);
  const repo = await loadRepository(deps, owner, name);
  const commit = await resolveCommit(deps, repo, ref);
  const [snapshot, latest] = await Promise.all([
    deps.store.getSnapshot(repo.id, commit.commitSha, deps.compat),
    deps.store.getLatestReady(repo.id),
  ]);
  const active = snapshot && snapshot.status !== "ready" && snapshot.status !== "failed";
  return {
    repository: repoInfo(repo),
    ref: commit.ref,
    commitSha: commit.commitSha,
    snapshot: view(deps, snapshot, repo),
    latestReady: view(deps, latest, repo),
    job: active ? await jobView(deps, await deps.store.getActiveSnapshotJob(snapshot.id)) : null,
  };
}

export interface EnsureOptions {
  userId?: string;
  /** Who asked (default "view") and how urgent it is (default: someone is waiting). */
  reason?: EnsureSnapshotInput["reason"];
  priority?: number;
  /** Runs only when a new analysis would start (bot check and analysis rate limits). Throw to refuse. */
  beforeNewAnalysis?: () => Promise<void>;
}

/** `POST /repos/{owner}/{repo}/snapshots`: 04 §3.2 steps 1–5. */
export async function ensureSnapshot(
  deps: ApiDeps,
  owner: string,
  name: string,
  rawRef: string | null | undefined,
  options: EnsureOptions = {},
): Promise<{ status: 200 | 202; snapshot: SnapshotView; job: JobView | null }> {
  assertRepoParams(owner, name);
  const ref = parseRef(rawRef);
  const repo = await loadRepository(deps, owner, name);
  const { commitSha } = await resolveCommit(deps, repo, ref);

  const existing = await deps.store.getSnapshot(repo.id, commitSha, deps.compat);
  if (existing?.status === "ready") return { status: 200, snapshot: view(deps, existing, repo)!, job: null };
  if (existing && existing.status !== "failed") {
    const job = await jobView(deps, await deps.store.getActiveSnapshotJob(existing.id));
    return { status: 202, snapshot: view(deps, existing, repo)!, job };
  }
  if (!deps.analysisEnabled) throw new CodedError("UPSTREAM_UNAVAILABLE", "New analyses are paused. Try again soon.");
  await options.beforeNewAnalysis?.();

  const result = await deps.store.ensureSnapshotRow({
    repositoryId: repo.id,
    commitSha,
    compat: deps.compat,
    reason: options.reason ?? "view",
    ...(options.priority !== undefined ? { priority: options.priority } : {}),
    ...(options.userId ? { requestedByUserId: options.userId } : {}),
  });
  if (result.state === "failed") {
    const code = result.snapshot.errorCode;
    throw code && code in CODE_GUARD ? new CodedError(code as keyof typeof CODE_GUARD) : new CodedError("ANALYSIS_FAILED");
  }
  if (result.state === "ready") return { status: 200, snapshot: view(deps, result.snapshot, repo)!, job: null };
  return { status: 202, snapshot: view(deps, result.snapshot, repo)!, job: await jobView(deps, result.job) };
}

/** Permanent snapshot failures that are reported with their own code. */
const CODE_GUARD = { REPO_EMPTY: 1, REPO_TOO_LARGE: 1, LANGUAGE_UNSUPPORTED: 1 } as const;

/** `GET /jobs/{id}` */
export async function getJobStatus(deps: ApiDeps, id: string): Promise<JobView> {
  assertId(id);
  const job = await deps.store.getJob(id);
  if (!job) throw new CodedError("NOT_FOUND");
  return (await jobView(deps, job))!;
}

async function loadSnapshot(deps: ApiDeps, id: string): Promise<{ snapshot: Snapshot; repo: Repository }> {
  assertId(id);
  const snapshot = await deps.store.getSnapshotById(id);
  if (!snapshot) throw new CodedError("NOT_FOUND");
  const repo = await deps.store.getRepositoryById(snapshot.repositoryId);
  if (!repo) throw new CodedError("NOT_FOUND");
  if (repo.blockedReason) throw new CodedError("REPO_BLOCKED");
  if (repo.isPrivate) throw new CodedError("REPO_PRIVATE");
  return { snapshot, repo };
}

/** `GET /snapshots/{id}` */
export async function getSnapshotStatus(deps: ApiDeps, id: string): Promise<SnapshotView> {
  const { snapshot, repo } = await loadSnapshot(deps, id);
  return view(deps, snapshot, repo)!;
}

/** `GET /snapshots/{id}/graph`: the artifact's location, for a 302. */
export async function getGraphLocation(deps: ApiDeps, id: string): Promise<string> {
  const { snapshot, repo } = await loadSnapshot(deps, id);
  const url = snapshot.status === "ready" && snapshot.artifactKey ? deps.graphUrl(snapshot, repo) : null;
  if (!url) throw new CodedError("NOT_FOUND");
  return url;
}

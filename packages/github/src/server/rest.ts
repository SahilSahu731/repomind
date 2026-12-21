import { assertRepoName, GitHubError } from "./errors";

/** The few REST calls RepoMind makes (RM-0503, 05 §10.3 fallback). Conditional requests save quota. */

export const GITHUB_API_BASE = "https://api.github.com";

export interface RestOptions {
  token?: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
  /** Called with x-ratelimit-remaining after every response (for logs). */
  onRateLimit?: (remaining: number | null, resource: string | null) => void;
}

/** Repository metadata in the shape `upsertRepositoryFromGitHub` takes. */
export interface GitHubRepository {
  githubRepoId: number;
  owner: string;
  name: string;
  isPrivate: boolean;
  defaultBranch: string | null;
  description: string | null;
  stars: number | null;
  primaryLanguage: string | null;
  topics: string[];
  archived: boolean;
  pushedAt: Date | null;
  /** Repository size in KB, as GitHub reports it (approximate). */
  sizeKb: number;
}

export type RepositoryResult =
  | { status: "ok"; repository: GitHubRepository; etag: string | null; moved: boolean }
  | { status: "not_modified" };

async function request(path: string, init: RequestInit & { etag?: string | null }, options: RestOptions): Promise<Response> {
  const doFetch = options.fetch ?? fetch;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "repomind",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (init.etag) headers["If-None-Match"] = init.etag;
  let res: Response;
  try {
    res = await doFetch(`${options.baseUrl ?? GITHUB_API_BASE}${path}`, {
      ...init,
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });
  } catch (error) {
    throw new GitHubError("UPSTREAM_UNAVAILABLE", `GitHub request failed: ${(error as Error).message}`);
  }
  const remaining = res.headers.get("x-ratelimit-remaining");
  options.onRateLimit?.(remaining === null ? null : Number(remaining), res.headers.get("x-ratelimit-resource"));
  return res;
}

/** Maps 403/429 rate limiting to RATE_LIMITED with the wait GitHub asks for. */
function rateLimitError(res: Response): GitHubError | null {
  const remaining = res.headers.get("x-ratelimit-remaining");
  const retryAfter = res.headers.get("retry-after");
  if (res.status !== 429 && !(res.status === 403 && (remaining === "0" || retryAfter))) return null;
  let waitMs = 60_000;
  if (retryAfter && /^\d+$/.test(retryAfter)) waitMs = Number(retryAfter) * 1000;
  else {
    const reset = res.headers.get("x-ratelimit-reset");
    if (reset && /^\d+$/.test(reset)) waitMs = Math.max(1000, Number(reset) * 1000 - Date.now());
  }
  return new GitHubError("RATE_LIMITED", `GitHub rate limit (${res.status})`, res.status, waitMs);
}

interface RawRepo {
  id: number;
  name: string;
  owner: { login: string };
  private: boolean;
  default_branch?: string | null;
  description?: string | null;
  stargazers_count?: number | null;
  language?: string | null;
  topics?: string[];
  archived?: boolean;
  pushed_at?: string | null;
  size?: number;
}

export function toGitHubRepository(raw: RawRepo): GitHubRepository {
  return {
    githubRepoId: raw.id,
    owner: raw.owner.login,
    name: raw.name,
    isPrivate: raw.private,
    defaultBranch: raw.default_branch ?? null,
    description: raw.description ?? null,
    stars: raw.stargazers_count ?? null,
    primaryLanguage: raw.language ?? null,
    topics: raw.topics ?? [],
    archived: raw.archived ?? false,
    pushedAt: raw.pushed_at ? new Date(raw.pushed_at) : null,
    sizeKb: raw.size ?? 0,
  };
}

/**
 * `GET /repos/{owner}/{repo}` with `If-None-Match`. Follows the 301 GitHub sends for renamed and
 * transferred repositories (`moved: true`; the body has the new owner and name).
 */
export async function getRepository(
  owner: string,
  repo: string,
  options: RestOptions & { etag?: string | null } = {},
): Promise<RepositoryResult> {
  assertRepoName(owner, repo);
  const res = await request(`/repos/${owner}/${repo}`, { method: "GET", etag: options.etag ?? null }, options);
  if (res.status === 304) return { status: "not_modified" };
  const limited = rateLimitError(res);
  if (limited) throw limited;
  if (res.status === 404 || res.status === 451)
    throw new GitHubError("REPO_NOT_FOUND", `${owner}/${repo} not found`, res.status);
  if (!res.ok) throw new GitHubError("UPSTREAM_UNAVAILABLE", `GitHub answered ${res.status}`, res.status);
  const repository = toGitHubRepository((await res.json()) as RawRepo);
  const moved =
    res.redirected || repository.owner.toLowerCase() !== owner.toLowerCase() || repository.name.toLowerCase() !== repo.toLowerCase();
  return { status: "ok", repository, etag: res.headers.get("etag"), moved };
}

/** `GET /repos/{o}/{r}/commits/{ref}` as a bare SHA: expands short SHAs and resolves refs over REST. */
export async function getCommitSha(owner: string, repo: string, ref: string, options: RestOptions = {}): Promise<string> {
  assertRepoName(owner, repo);
  const res = await request(
    `/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`,
    { method: "GET", headers: { Accept: "application/vnd.github.sha" } },
    options,
  );
  const limited = rateLimitError(res);
  if (limited) throw limited;
  if (res.status === 404) throw new GitHubError("REPO_NOT_FOUND", `${owner}/${repo} not found`, 404);
  if (res.status === 422 || res.status === 409) throw new GitHubError("REF_NOT_FOUND", `No commit for ${ref}`, res.status);
  if (!res.ok) throw new GitHubError("UPSTREAM_UNAVAILABLE", `GitHub answered ${res.status}`, res.status);
  const sha = (await res.text()).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError("UPSTREAM_UNAVAILABLE", "Unexpected commit response");
  return sha;
}

/** `GET /repos/{o}/{r}/commits/{sha}` → the committer date (used by the forward-only rule). */
export async function getCommitDate(owner: string, repo: string, sha: string, options: RestOptions = {}): Promise<Date | null> {
  assertRepoName(owner, repo);
  const res = await request(`/repos/${owner}/${repo}/commits/${sha}`, { method: "GET" }, options);
  if (!res.ok) return null;
  const body = (await res.json()) as { commit?: { committer?: { date?: string } } };
  const date = body.commit?.committer?.date;
  return date ? new Date(date) : null;
}

/** A pull request's two sides (RM-1204 pull maps): what GitHub's "Files changed" tab compares. */
export interface PullRequestRefs {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  author: string | null;
  /** Branch names as GitHub shows them ("main", "fork-owner:feature"). */
  baseLabel: string;
  headLabel: string;
  /** The head commit. For a pull request from a fork it lives in the base repository too, under refs/pull. */
  headSha: string;
  /** Where the branch started from the base: comparing this with the head is "what the PR changes". */
  mergeBaseSha: string;
  /** False when the head is from another repository. */
  sameRepository: boolean;
}

interface RawPull {
  number: number;
  title: string;
  state: string;
  merged_at?: string | null;
  draft?: boolean;
  user?: { login?: string } | null;
  base: { label: string; sha: string; repo?: { full_name?: string } | null };
  head: { label: string; sha: string; repo?: { full_name?: string } | null };
}

const SHA40 = /^[0-9a-f]{40}$/;

/**
 * `GET /repos/{o}/{r}/pulls/{n}`, then `GET /repos/{o}/{r}/compare/{base}...{head}` for the merge
 * base. Two requests, both cheap with a token. Missing, private, or not a pull request (an issue
 * number): REF_NOT_FOUND, or REPO_NOT_FOUND when the repository itself is missing.
 */
export async function getPullRequest(owner: string, repo: string, number: number, options: RestOptions = {}): Promise<PullRequestRefs> {
  assertRepoName(owner, repo);
  if (!Number.isSafeInteger(number) || number < 1) throw new GitHubError("REF_NOT_FOUND", "Not a pull request number");
  const res = await request(`/repos/${owner}/${repo}/pulls/${number}`, { method: "GET" }, options);
  const limited = rateLimitError(res);
  if (limited) throw limited;
  if (res.status === 404 || res.status === 451) {
    // GitHub answers 404 for both a missing repository and a missing pull request; tell them apart.
    const repoRes = await request(`/repos/${owner}/${repo}`, { method: "GET" }, options);
    if (repoRes.status === 404 || repoRes.status === 451) throw new GitHubError("REPO_NOT_FOUND", `${owner}/${repo} not found`, repoRes.status);
    throw new GitHubError("REF_NOT_FOUND", `No pull request #${number}`, 404);
  }
  if (!res.ok) throw new GitHubError("UPSTREAM_UNAVAILABLE", `GitHub answered ${res.status}`, res.status);
  const pr = (await res.json()) as RawPull;
  if (!SHA40.test(pr.base?.sha ?? "") || !SHA40.test(pr.head?.sha ?? "")) throw new GitHubError("UPSTREAM_UNAVAILABLE", "Unexpected pull request response");

  let mergeBase: string;
  try {
    mergeBase = await getMergeBase(owner, repo, pr.base.sha, pr.head.sha, options);
  } catch (error) {
    // A head that no longer exists (force-pushed away, or a deleted fork) can't be compared.
    if (error instanceof GitHubError && error.code === "REF_NOT_FOUND") throw new GitHubError("REF_NOT_FOUND", `Pull request #${number} can't be compared any more`, error.status);
    throw error;
  }

  return {
    number: pr.number,
    title: pr.title,
    state: pr.merged_at ? "merged" : pr.state === "open" ? "open" : "closed",
    draft: pr.draft ?? false,
    author: pr.user?.login ?? null,
    baseLabel: pr.base.label,
    headLabel: pr.head.label,
    headSha: pr.head.sha,
    mergeBaseSha: mergeBase,
    sameRepository: (pr.head.repo?.full_name ?? "").toLowerCase() === (pr.base.repo?.full_name ?? "").toLowerCase(),
  };
}

/**
 * The commit where `head` split off from `base` (`GET /repos/{o}/{r}/compare/{base}...{head}`): what
 * GitHub's three-dot compare and a pull request's "Files changed" are measured against.
 */
export async function getMergeBase(owner: string, repo: string, base: string, head: string, options: RestOptions = {}): Promise<string> {
  assertRepoName(owner, repo);
  const enc = (ref: string) => ref.split("/").map(encodeURIComponent).join("/");
  const res = await request(`/repos/${owner}/${repo}/compare/${enc(base)}...${enc(head)}?per_page=1`, { method: "GET" }, options);
  const limited = rateLimitError(res);
  if (limited) throw limited;
  if (res.status === 404 || res.status === 422) throw new GitHubError("REF_NOT_FOUND", `Can't compare ${base} with ${head}`, res.status);
  if (!res.ok) throw new GitHubError("UPSTREAM_UNAVAILABLE", `GitHub answered ${res.status}`, res.status);
  const sha = ((await res.json()) as { merge_base_commit?: { sha?: string } }).merge_base_commit?.sha ?? "";
  if (!SHA40.test(sha)) throw new GitHubError("UPSTREAM_UNAVAILABLE", "Unexpected compare response");
  return sha;
}

/** Where to download a commit's source: codeload for public repos, the API (with a token) for private ones. */
export function tarballUrl(input: { owner: string; repo: string; commitSha: string; private: boolean }): string {
  assertRepoName(input.owner, input.repo);
  if (!/^[0-9a-f]{40}$/.test(input.commitSha)) throw new Error("commitSha must be a full SHA");
  return input.private
    ? `${GITHUB_API_BASE}/repos/${input.owner}/${input.repo}/tarball/${input.commitSha}`
    : `https://codeload.github.com/${input.owner}/${input.repo}/tar.gz/${input.commitSha}`;
}

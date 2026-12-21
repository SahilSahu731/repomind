/** Errors from GitHub calls, already mapped to RepoMind error codes (05 §9.4). */
export type GitHubErrorCode =
  | "REPO_NOT_FOUND"
  | "REF_NOT_FOUND"
  | "RATE_LIMITED"
  | "UPSTREAM_UNAVAILABLE"
  /** ls-refs didn't answer in time (huge repos); callers fall back to REST. */
  | "TIMEOUT";

export class GitHubError extends Error {
  override readonly name = "GitHubError";
  constructor(
    readonly code: GitHubErrorCode,
    message: string,
    readonly status?: number,
    /** For RATE_LIMITED: how long to wait before retrying. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** Owner and repo names as GitHub allows them; anything else never reaches a URL. */
export function assertRepoName(owner: string, repo: string): void {
  if (!NAME.test(owner) || !NAME.test(repo) || [".", ".."].includes(owner) || [".", ".."].includes(repo))
    throw new GitHubError("REPO_NOT_FOUND", `Invalid repository name: ${owner}/${repo}`);
}

export const isSha = (value: string): boolean => /^[0-9a-f]{40}$/.test(value);

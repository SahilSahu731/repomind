import "server-only";

/**
 * Server-only GitHub access (05 §10.3, §11): ref resolution over git protocol v2, the REST calls we
 * need with ETags, and GitHub App installation tokens.
 */
export { assertRepoName, GitHubError, isSha, type GitHubErrorCode } from "./errors";
export { decodePktLines, pktLine, type Packet } from "./pktline";
export { lsRefs, lsRefsRequestBody, parseLsRefs, type LsRefsOptions, type RemoteRef } from "./lsRefs";
export { resolveRef, type ResolvedRef, type ResolveRefOptions } from "./resolveRef";
export {
  getCommitDate,
  getCommitSha,
  getMergeBase,
  getPullRequest,
  getRepository,
  GITHUB_API_BASE,
  tarballUrl,
  toGitHubRepository,
  type GitHubRepository,
  type PullRequestRefs,
  type RepositoryResult,
  type RestOptions,
} from "./rest";
export {
  createAppJwt,
  createInstallationTokenProvider,
  normalizePrivateKey,
  type InstallationTokenProvider,
} from "./appAuth";

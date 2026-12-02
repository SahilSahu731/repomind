export { parseGitHubRepository } from "./repositoryUrl";

/** A repository's RepoMind map path: the URL swap, `github.com/o/r` → `/o/r` (05 §10.1). */
export function repoMindPath(input: { owner: string; repo: string }): string {
  return `/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`;
}
export * from "./routes";

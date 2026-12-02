import { isShaLike, isValidOwner, isValidRepo } from "@repomind/github";

const NOT_MAP = new Set(["-", "api", "_next"]);

/**
 * True for a map URL (`/{owner}/{repo}/…`) whose owner, repo or commit SHA can't exist on GitHub.
 * Checked in the proxy so the answer is a real 404 before the page starts streaming.
 */
export function isInvalidMapPath(pathname: string): boolean {
  const [owner, repo, kind, sha] = pathname.split("/").slice(1);
  if (!owner || !repo || NOT_MAP.has(owner)) return false;
  if (!isValidOwner(owner) || !isValidRepo(decodeURIComponent(repo))) return true;
  return kind === "commit" && (!sha || !isShaLike(sha));
}

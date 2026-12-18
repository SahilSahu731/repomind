import { isShaLike, isValidOwner, isValidRepo } from "@repomind/github";
import { parseCompareSpec } from "@/lib/compare/spec";

const NOT_MAP = new Set(["-", "api", "_next"]);

/**
 * True for a map URL (`/{owner}/{repo}/…`) whose owner, repo or commit SHA can't exist on GitHub.
 * Checked in the proxy so the answer is a real 404 before the page starts streaming.
 */
export function isInvalidMapPath(pathname: string): boolean {
  const [owner, repo, kind, sha, ...more] = pathname.split("/").slice(1);
  if (!owner || !repo || NOT_MAP.has(owner)) return false;
  if (!isValidOwner(owner) || !isValidRepo(decodeURIComponent(repo))) return true;
  if (kind === "commit") return !sha || !isShaLike(sha);
  if (kind === "pull") return !sha || !/^[1-9]\d{0,8}$/.test(sha) || more.length > 0;
  if (kind === "compare" && sha) {
    try {
      return parseCompareSpec(decodeURIComponent([sha, ...more].join("/"))) === null;
    } catch {
      return true;
    }
  }
  return false;
}

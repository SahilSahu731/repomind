/**
 * Compare URLs (RM-1204): `/{owner}/{repo}/compare/{base}...{head}`, mirroring GitHub's. Client-safe.
 * Three dots compare `head` with where it split off from `base` (what a branch adds), two dots
 * compare the two commits directly, and no dots compare `head` with the default branch.
 */

export interface CompareSpec {
  /** null: the default branch. */
  base: string | null;
  head: string;
  /** `...`: measure from the merge base, as GitHub does. */
  threeDot: boolean;
}

export const MAX_REF_LENGTH = 250;

/** A branch, tag or SHA that `git check-ref-format` would allow (and nothing that could escape a URL). */
export function isRefLike(ref: string): boolean {
  if (!ref || ref.length > MAX_REF_LENGTH) return false;
  // Control characters, spaces and git's reserved characters.
  if (/[\u0000-\u0020\u007f~^:?*[\\]/.test(ref)) return false;
  if (ref.includes("..") || ref.includes("//") || ref.includes("@{")) return false;
  if (ref === "@" || ref.startsWith("/") || ref.startsWith("-") || ref.endsWith("/") || ref.endsWith(".") || ref.endsWith(".lock")) return false;
  return ref.split("/").every((part) => part !== "" && !part.startsWith("."));
}

/** Parses the part after `/compare/`. Null when it isn't a comparison GitHub would accept. */
export function parseCompareSpec(raw: string): CompareSpec | null {
  const three = raw.indexOf("...");
  const two = three === -1 ? raw.indexOf("..") : -1;
  const at = three !== -1 ? three : two;
  if (at === -1) return isRefLike(raw) ? { base: null, head: raw, threeDot: true } : null;
  const base = raw.slice(0, at);
  const head = raw.slice(at + (three !== -1 ? 3 : 2));
  if (!isRefLike(base) || !isRefLike(head)) return null;
  return { base, head, threeDot: three !== -1 };
}

const segments = (ref: string) => ref.split("/").map(encodeURIComponent).join("/");

/** The RepoMind path for a comparison. A null base means the default branch. */
export function compareHref(owner: string, repo: string, base: string | null, head: string, threeDot = true): string {
  const spec = base === null ? segments(head) : `${segments(base)}${threeDot ? "..." : ".."}${segments(head)}`;
  return `/${owner}/${repo}/compare/${spec}`;
}

/** GitHub's own page for the same comparison. */
export function gitHubCompareUrl(owner: string, repo: string, spec: CompareSpec): string {
  return `https://github.com${compareHref(owner, repo, spec.base, spec.head, spec.threeDot)}`;
}

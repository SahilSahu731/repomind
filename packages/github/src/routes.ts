/**
 * URL rules for the map routes (05 §9.1, §10). Pure and browser-safe: the web app's route
 * segments and the viewer both use these.
 */

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** GitHub's owner rule: 1–39 chars, alphanumeric or `-`, not starting with `-`. */
export function isValidOwner(owner: string): boolean {
  return OWNER.test(owner);
}

/** GitHub's repository rule, never `.` or `..`. */
export function isValidRepo(repo: string): boolean {
  return REPO.test(repo) && repo !== "." && repo !== "..";
}

/**
 * Single-segment pages we own. Everything else at `/{x}` is a GitHub owner and redirects there
 * (05 §10.2 rule 3). GitHub reserves all of these names (RM-0007), so they never hide an owner.
 */
export const APP_PAGES: ReadonlySet<string> = new Set([
  "about",
  "dashboard",
  "explore",
  "login",
  "pricing",
  "settings",
  "status",
  "privacy",
  "terms",
  "trust",
  "support",
  "data-controls",
]);

/**
 * Decode a catch-all param's segments (they arrive percent-encoded, 05 §10.2 rule 6).
 * Returns `null` for an invalid encoding, which the route answers with 400.
 */
export function decodeSegments(segments: readonly string[]): string[] | null {
  try {
    return segments.map((s) => decodeURIComponent(s));
  } catch {
    return null;
  }
}

/** A full or abbreviated commit SHA (7–40 hex). */
export function isShaLike(value: string): boolean {
  return /^[0-9a-f]{7,40}$/i.test(value);
}

export type MapRoute =
  | { kind: "repo"; owner: string; repo: string }
  /** `rest` is `ref/…/path` joined by `/`: refs can contain `/`, so the split needs ls-refs (05 §10.3). */
  | { kind: "tree" | "blob"; owner: string; repo: string; rest: string }
  | { kind: "commit"; owner: string; repo: string; sha: string };

/** The GitHub URL a RepoMind map route mirrors (the URL swap in reverse). */
export function gitHubUrlFor(route: MapRoute): string {
  const base = `https://github.com/${route.owner}/${route.repo}`;
  const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");
  switch (route.kind) {
    case "repo":
      return base;
    case "commit":
      return `${base}/commit/${route.sha}`;
    default:
      return `${base}/${route.kind}/${enc(route.rest)}`;
  }
}

/** The RepoMind path for a route, with `owner` and `repo` swapped for their canonical casing. */
export function mapPathFor(route: MapRoute, canonical?: { owner: string; repo: string }): string {
  const owner = canonical?.owner ?? route.owner;
  const repo = canonical?.repo ?? route.repo;
  return gitHubUrlFor({ ...route, owner, repo }).slice("https://github.com".length);
}

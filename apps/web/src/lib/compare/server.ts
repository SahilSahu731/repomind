import "server-only";
import { getMergeBase, getPullRequest, getRepository, GitHubError, type PullRequestRefs } from "@repomind/github/server";
import type { CompareSpec } from "./spec";

/** One side of a comparison: what to show, and what to analyze ("" is the default branch). */
export interface CompareSide {
  label: string;
  ref: string;
}

export interface ResolvedCompare {
  base: CompareSide;
  head: CompareSide;
  /** Said under the title, e.g. how the base was chosen. */
  note: string | null;
}

export type PullResult =
  | { kind: "ok"; pr: PullRequestRefs; base: CompareSide; head: CompareSide }
  | { kind: "missing" }
  | { kind: "private" }
  | { kind: "unavailable" };

const TTL_MS = 2 * 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await load();
  if (cache.size > 2000) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

const auth = () => ({ timeoutMs: 4000, ...(process.env.GITHUB_TOKEN ? { token: process.env.GITHUB_TOKEN } : {}) });
/** E2E runs have no GitHub: fixtures for the e2e owner, nothing else. */
const mocked = () => process.env.REPOMIND_E2E_MOCK_API === "1";

/**
 * The two commits a compare URL means. Three dots measure from the merge base, as GitHub does;
 * when GitHub can't say (rate limit, outage), the base itself is used and the page says so.
 */
export async function resolveCompare(owner: string, repo: string, spec: CompareSpec): Promise<ResolvedCompare> {
  const base: CompareSide = { label: spec.base ?? "default branch", ref: spec.base ?? "" };
  const head: CompareSide = { label: spec.head, ref: spec.head };
  if (!spec.threeDot || mocked()) return { base, head, note: null };
  try {
    const mergeBase = await cached(`mb:${owner}/${repo}:${spec.base ?? "HEAD"}...${spec.head}`.toLowerCase(), () =>
      getMergeBase(owner, repo, spec.base ?? "HEAD", spec.head, auth()),
    );
    return { base: { ...base, ref: mergeBase }, head, note: `Measured from where ${spec.head} split off from ${base.label} (${mergeBase.slice(0, 7)}).` };
  } catch (error) {
    // A ref GitHub doesn't know: the page reports it per side when analysis asks for it.
    if (error instanceof GitHubError && (error.code === "REF_NOT_FOUND" || error.code === "REPO_NOT_FOUND")) return { base, head, note: null };
    return { base, head, note: `GitHub couldn't find where ${spec.head} split off, so this compares the two directly.` };
  }
}

const E2E_PULL: PullRequestRefs = {
  number: 7,
  title: "Move auth into its own module",
  state: "open",
  draft: false,
  author: "e2e-user",
  baseLabel: "e2e-org:main",
  headLabel: "e2e-org:auth-module",
  headSha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
  mergeBaseSha: "0f9e8d7c6b5a49382716f5e4d3c2b1a098765432",
  sameRepository: true,
};

/** A public pull request's sides. Private repositories are never described, not even by title. */
export async function resolvePull(owner: string, repo: string, number: number): Promise<PullResult> {
  if (mocked()) return owner === "e2e-org" && number === 7 ? pullSides(E2E_PULL) : { kind: "missing" };
  try {
    const meta = await cached(`repo:${owner}/${repo}`.toLowerCase(), () => getRepository(owner, repo, auth()));
    if (meta.status !== "ok") return { kind: "unavailable" };
    if (meta.repository.isPrivate) return { kind: "private" };
    return pullSides(await cached(`pr:${owner}/${repo}#${number}`.toLowerCase(), () => getPullRequest(owner, repo, number, auth())));
  } catch (error) {
    if (error instanceof GitHubError && (error.code === "REF_NOT_FOUND" || error.code === "REPO_NOT_FOUND")) return { kind: "missing" };
    return { kind: "unavailable" };
  }
}

function pullSides(pr: PullRequestRefs): PullResult {
  return {
    kind: "ok",
    pr,
    base: { label: pr.baseLabel.replace(/^[^:]+:/, ""), ref: pr.mergeBaseSha },
    head: { label: pr.sameRepository ? pr.headLabel.replace(/^[^:]+:/, "") : pr.headLabel, ref: pr.headSha },
  };
}

import "server-only";
import { getRepository, GitHubError } from "@repomind/github/server";

type Name = { owner: string; repo: string };
const TTL_OK = 60 * 60 * 1000;
const TTL_FAIL = 60 * 1000;
const cache = new Map<string, { at: number; ttl: number; value: Name | null }>();

/**
 * GitHub's casing for a repository, or `null` when unknown (not found, private, offline, or
 * rate-limited). Names are case-insensitive, so the key is lower-cased (05 §10.5).
 */
export async function canonicalName(owner: string, repo: string): Promise<Name | null> {
  const key = `${owner}/${repo}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  let value: Name | null = null;
  let ttl = TTL_FAIL;
  try {
    const result = await getRepository(owner, repo, { timeoutMs: 1500, ...(process.env.GITHUB_TOKEN ? { token: process.env.GITHUB_TOKEN } : {}) });
    if (result.status === "ok") {
      value = { owner: result.repository.owner, repo: result.repository.name };
      ttl = TTL_OK;
    }
  } catch (error) {
    if (error instanceof GitHubError && error.code === "REPO_NOT_FOUND") ttl = TTL_OK / 4;
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, { at: Date.now(), ttl, value });
  return value;
}

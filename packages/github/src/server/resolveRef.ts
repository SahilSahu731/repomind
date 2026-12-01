import { GitHubError, isSha } from "./errors";
import { lsRefs, type RemoteRef } from "./lsRefs";
import { getCommitSha, getRepository, type RestOptions } from "./rest";

/**
 * Turns what follows `/tree/` (or nothing) into a commit (05 §10.3): `main`, `feature/x/src/lib`,
 * `v1.2.0`, a full or short SHA. Refs may contain `/`, so the longest matching ref wins and the rest
 * is the path.
 */

export interface ResolvedRef {
  commitSha: string;
  /** `HEAD`, `refs/heads/…`, `refs/tags/…`, or the SHA itself. */
  ref: string;
  kind: "default" | "branch" | "tag" | "commit";
  /** The short name as written in URLs (`main`, `v1.0.0`, a SHA); empty for the default branch. */
  name: string;
  /** Folder or file path after the ref, without slashes at either end. */
  path: string;
  /** Known when resolving HEAD. */
  defaultBranch?: string;
}

export interface ResolveRefOptions {
  owner: string;
  repo: string;
  /** Everything after `/tree/`; empty or undefined for the default branch. */
  refAndPath?: string;
  token?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  rest?: RestOptions;
}

const trimSlashes = (s: string) => s.replace(/^\/+|\/+$/g, "");

export async function resolveRef(options: ResolveRefOptions): Promise<ResolvedRef> {
  const { owner, repo } = options;
  const rest: RestOptions = { ...(options.fetch ? { fetch: options.fetch } : {}), ...(options.token ? { token: options.token } : {}), ...options.rest };
  const input = trimSlashes(options.refAndPath ?? "");
  const segments = input ? input.split("/") : [];
  const first = segments[0] ?? "";
  const restPath = (n: number) => segments.slice(n).join("/");
  const ls = (prefixes: string[]) =>
    lsRefs({
      owner,
      repo,
      prefixes,
      ...(options.token ? { token: options.token } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });

  // Default branch.
  if (!first || first === "HEAD") {
    try {
      const head = (await ls(["HEAD"])).find((r) => r.name === "HEAD");
      if (!head) throw new GitHubError("REF_NOT_FOUND", `${owner}/${repo} has no default branch (empty repository?)`);
      const target = head.symrefTarget?.replace(/^refs\/heads\//, "");
      return { commitSha: head.oid, ref: "HEAD", kind: "default", name: "", path: restPath(1), ...(target ? { defaultBranch: target } : {}) };
    } catch (error) {
      if (!(error instanceof GitHubError && error.code === "TIMEOUT")) throw error;
      const meta = await getRepository(owner, repo, rest);
      if (meta.status !== "ok" || !meta.repository.defaultBranch) throw new GitHubError("REF_NOT_FOUND", "No default branch");
      const sha = await getCommitSha(owner, repo, meta.repository.defaultBranch, rest);
      return { commitSha: sha, ref: "HEAD", kind: "default", name: "", path: restPath(1), defaultBranch: meta.repository.defaultBranch };
    }
  }

  // A full SHA is used directly.
  if (isSha(first)) return { commitSha: first, ref: first, kind: "commit", name: first, path: restPath(1) };

  let refs: RemoteRef[] | null;
  try {
    refs = await ls([`refs/heads/${first}`, `refs/tags/${first}`]);
  } catch (error) {
    if (!(error instanceof GitHubError && error.code === "TIMEOUT")) throw error;
    refs = null;
  }

  if (refs) {
    const byName = new Map(refs.map((r) => [r.name, r]));
    for (let n = segments.length; n >= 1; n--) {
      const name = segments.slice(0, n).join("/");
      const branch = byName.get(`refs/heads/${name}`);
      if (branch) return { commitSha: branch.oid, ref: branch.name, kind: "branch", name, path: restPath(n) };
      const tag = byName.get(`refs/tags/${name}`);
      if (tag) return { commitSha: tag.peeled ?? tag.oid, ref: tag.name, kind: "tag", name, path: restPath(n) };
    }
  }

  // A short SHA (or ls-refs timed out): ask REST, longest candidate first.
  const candidates = refs
    ? /^[0-9a-f]{7,39}$/.test(first)
      ? [1]
      : []
    : Array.from({ length: Math.min(segments.length, 5) }, (_, i) => Math.min(segments.length, 5) - i);
  for (const n of candidates) {
    const name = segments.slice(0, n).join("/");
    try {
      const sha = await getCommitSha(owner, repo, name, rest);
      const kind = /^[0-9a-f]{7,39}$/.test(name) ? "commit" : "branch";
      return { commitSha: sha, ref: kind === "commit" ? sha : `refs/heads/${name}`, kind, name, path: restPath(n) };
    } catch (error) {
      if (!(error instanceof GitHubError && error.code === "REF_NOT_FOUND")) throw error;
    }
  }
  throw new GitHubError("REF_NOT_FOUND", `No branch, tag, or commit named ${first} in ${owner}/${repo}`);
}

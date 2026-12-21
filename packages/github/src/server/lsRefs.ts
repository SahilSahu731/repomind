import { assertRepoName, GitHubError } from "./errors";
import { DELIM, decodePktLines, FLUSH, pktLine } from "./pktline";

/**
 * `ls-refs` over git smart HTTP, protocol v2 (05 §10.3, ADR-018, RM-0006): one small POST to
 * github.com that answers "what commit is this ref?" without spending REST API quota.
 */

export interface RemoteRef {
  /** Full name: `HEAD`, `refs/heads/main`, `refs/tags/v1.0.0`. */
  name: string;
  /** The ref's object id. */
  oid: string;
  /** For annotated tags: the commit they point at. */
  peeled?: string;
  /** For symbolic refs (HEAD): `refs/heads/main`. */
  symrefTarget?: string;
}

export interface LsRefsOptions {
  owner: string;
  repo: string;
  /** `ref-prefix` arguments, e.g. `HEAD`, `refs/heads/feature`. Prefix matches: filter exact names yourself. */
  prefixes: string[];
  /** Installation token for private repositories (basic auth as `x-access-token`). */
  token?: string;
  /** Default 5 s; huge repos (torvalds/linux) can take 35 s, so callers fall back to REST. */
  timeoutMs?: number;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export function lsRefsRequestBody(prefixes: string[]): string {
  return (
    pktLine("command=ls-refs\n") +
    pktLine("agent=repomind\n") +
    DELIM +
    pktLine("symrefs\n") +
    pktLine("peel\n") +
    prefixes.map((p) => pktLine(`ref-prefix ${p}\n`)).join("") +
    FLUSH
  );
}

export function parseLsRefs(body: Uint8Array): RemoteRef[] {
  const refs: RemoteRef[] = [];
  for (const packet of decodePktLines(body)) {
    if (packet.type !== "data") continue;
    const [oid, name, ...attrs] = packet.text.split(" ");
    if (!oid || !name || !/^[0-9a-f]{40}$/.test(oid)) continue;
    const ref: RemoteRef = { name, oid };
    for (const attr of attrs) {
      if (attr.startsWith("symref-target:")) ref.symrefTarget = attr.slice("symref-target:".length);
      else if (attr.startsWith("peeled:")) ref.peeled = attr.slice("peeled:".length);
    }
    refs.push(ref);
  }
  return refs;
}

export async function lsRefs(options: LsRefsOptions): Promise<RemoteRef[]> {
  assertRepoName(options.owner, options.repo);
  const doFetch = options.fetch ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 5_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const headers: Record<string, string> = {
    "Content-Type": "application/x-git-upload-pack-request",
    Accept: "application/x-git-upload-pack-result",
    "Git-Protocol": "version=2",
    "User-Agent": "repomind",
  };
  if (options.token)
    headers.Authorization = `Basic ${Buffer.from(`x-access-token:${options.token}`).toString("base64")}`;

  let res: Response;
  try {
    res = await doFetch(`https://github.com/${options.owner}/${options.repo}.git/git-upload-pack`, {
      method: "POST",
      headers,
      body: lsRefsRequestBody(options.prefixes),
      signal,
      redirect: "follow",
    });
  } catch (error) {
    if (timeout.aborted) throw new GitHubError("TIMEOUT", `ls-refs timed out for ${options.owner}/${options.repo}`);
    if (options.signal?.aborted) throw error;
    throw new GitHubError("UPSTREAM_UNAVAILABLE", `ls-refs failed: ${(error as Error).message}`);
  }
  // A missing *or private* repository answers 401 without credentials (RM-0006).
  if (res.status === 401 || res.status === 403 || res.status === 404)
    throw new GitHubError("REPO_NOT_FOUND", `${options.owner}/${options.repo} not found`, res.status);
  if (!res.ok) throw new GitHubError("UPSTREAM_UNAVAILABLE", `ls-refs answered ${res.status}`, res.status);
  try {
    return parseLsRefs(new Uint8Array(await res.arrayBuffer()));
  } catch (error) {
    if (timeout.aborted) throw new GitHubError("TIMEOUT", `ls-refs timed out for ${options.owner}/${options.repo}`);
    throw new GitHubError("UPSTREAM_UNAVAILABLE", `Bad ls-refs response: ${(error as Error).message}`);
  }
}

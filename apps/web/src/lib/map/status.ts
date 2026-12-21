import "server-only";
import { unstable_cache } from "next/cache";
import { CodedError } from "@repomind/db";
import type { MapRoute } from "@repomind/github";
import { GitHubError } from "@repomind/github/server";
import { repoNameTag } from "@/lib/cacheTags";
import { withDeadline } from "@/lib/deadline";
import { noteDbError } from "@/lib/dbOutage";
import { apiDeps } from "@/lib/apiV1/deps";
import { getRepoStatus, type RepoStatus } from "@/lib/apiV1/service";

/** What the map page knows on the server (RM-0604). The client takes over from here. */
export type MapStatus =
  | { kind: "ok"; ref: string; path: string; status: RepoStatus }
  /** A designed error state (01 §8 F1). */
  | { kind: "error"; ref: string; path: string; code: string }
  /** The server couldn't tell (no database, GitHub slow): the client asks the API itself. */
  | { kind: "unknown"; ref: string; path: string };

/**
 * How long the server waits for the status before rendering the page anyway. Past this, the page
 * renders in the "unknown" state and the client asks the API itself, so a slow or unreachable
 * database never leaves visitors on the loading screen.
 */
export const STATUS_DEADLINE_MS = 4000;

const KNOWN = new Set(["REPO_NOT_FOUND", "REPO_PRIVATE", "REPO_BLOCKED", "REF_NOT_FOUND", "INVALID_REPO_URL", "INVALID_INPUT"]);

async function load(owner: string, repo: string, kind: MapRoute["kind"], rest: string): Promise<MapStatus> {
  let ref = kind === "commit" ? rest : "";
  let path = "";
  try {
    const deps = apiDeps();
    if (kind === "tree" || kind === "blob") {
      const resolved = await deps.github.resolveRef(owner, repo, rest);
      ref = resolved.kind === "default" ? "" : resolved.name || resolved.commitSha;
      path = resolved.path;
    }
    return { kind: "ok", ref, path, status: await getRepoStatus(deps, owner, repo, ref || null) };
  } catch (e) {
    noteDbError(e);
    const code = e instanceof CodedError ? e.code : e instanceof GitHubError ? e.code : null;
    if (code && KNOWN.has(code)) return { kind: "error", ref, path, code };
    return unknownStatus(kind, rest);
  }
}

/** The status when the server couldn't tell. Best effort without GitHub: for tree and blob URLs the first segment is the ref. */
function unknownStatus(kind: MapRoute["kind"], rest: string): MapStatus {
  if (kind === "tree" || kind === "blob") {
    const [first = "", ...more] = rest.split("/");
    return { kind: "unknown", ref: first, path: more.join("/") };
  }
  return { kind: "unknown", ref: kind === "commit" ? rest : "", path: "" };
}


/**
 * Cached per URL for 30 s and tagged `repo:{owner}/{name}`, so the worker's revalidation
 * after a snapshot finishes shows the new map at once (04 §4.1).
 */
export function loadMapStatus(route: MapRoute): Promise<MapStatus> {
  // E2E runs mock the API in the browser, so the server must not answer first.
  if (process.env.REPOMIND_E2E_MOCK_API === "1") {
    const [ref = "", ...path] = route.kind === "tree" || route.kind === "blob" ? route.rest.split("/") : [route.kind === "commit" ? route.sha : ""];
    return Promise.resolve({ kind: "unknown", ref, path: path.join("/") });
  }
  const rest = route.kind === "commit" ? route.sha : route.kind === "repo" ? "" : route.rest;
  const cached = unstable_cache(load, ["map-status", route.owner, route.repo, route.kind, rest], {
    revalidate: 30,
    tags: [repoNameTag(route.owner, route.repo)],
  })(route.owner, route.repo, route.kind, rest);
  return withDeadline(cached, STATUS_DEADLINE_MS, unknownStatus(route.kind, rest));
}

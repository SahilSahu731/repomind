import "server-only";
import { notFound, permanentRedirect } from "next/navigation";
import { decodeSegments, isShaLike, isValidOwner, isValidRepo, mapPathFor, type MapRoute } from "@repomind/github";
import { canonicalName } from "./canonical";

type Search = Record<string, string | string[] | undefined>;

function query(search: Search): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) for (const item of [v ?? []].flat()) qs.append(k, item);
  const s = qs.toString();
  return s ? `?${s}` : "";
}

/** Build a map route from raw params; invalid names or SHAs give a 404 (05 §9.1). */
export function parseMapParams(
  params: { owner: string; repo: string; refAndPath?: string[]; sha?: string },
  kind: MapRoute["kind"],
): MapRoute {
  const { owner, repo } = params;
  if (!isValidOwner(owner) || !isValidRepo(repo)) notFound();
  if (kind === "repo") return { kind, owner, repo };
  if (kind === "commit") {
    if (!params.sha || !isShaLike(params.sha)) notFound();
    return { kind, owner, repo, sha: params.sha.toLowerCase() };
  }
  const raw = params.refAndPath ?? [];
  // Next may hand segments over decoded already; a stray `%` then isn't an encoding error.
  const segments = decodeSegments(raw) ?? raw;
  if (segments.length === 0 || segments.some((s) => s === "" || s === "." || s === "..")) notFound();
  return { kind, owner, repo, rest: segments.join("/") };
}

/** 308 to GitHub's casing when the URL's casing differs (05 §10.5). Commit URLs keep their SHA. */
export async function enforceCanonical(route: MapRoute, search: Search): Promise<MapRoute> {
  const canonical = await canonicalName(route.owner, route.repo);
  if (canonical && (canonical.owner !== route.owner || canonical.repo !== route.repo)) {
    permanentRedirect(mapPathFor(route, canonical) + query(search));
  }
  return route;
}

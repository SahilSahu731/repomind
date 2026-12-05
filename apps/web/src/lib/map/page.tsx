import "server-only";
import type { Metadata } from "next";
import type { MapRoute } from "@repomind/github";
import { describedSnapshot, MapShell } from "@/app/[owner]/[repo]/MapShell";
import { enforceCanonical, parseMapParams } from "./route";
import { loadMapStatus } from "./status";

type Search = Record<string, string | string[] | undefined>;
type Params = { owner: string; repo: string; refAndPath?: string[]; sha?: string };

/** Title, description, canonical, and `noindex` until a map is ready (RM-0604). */
export async function mapMetadata(params: Params, kind: MapRoute["kind"]): Promise<Metadata> {
  const route = parseMapParams(params, kind);
  const status = await loadMapStatus(route);
  const snap = describedSnapshot(status);
  const name = `${route.owner}/${route.repo}`;
  const s = snap?.stats;
  const description = s
    ? `Interactive architecture map of ${name}: ${s.files.toLocaleString("en-US")} files, ${s.edges.toLocaleString("en-US")} imports, ${s.cycles} cycles, ${s.entryPoints} entry points.`
    : `Interactive architecture map of ${name}.`;
  return {
    title: `${name} architecture map`,
    description,
    alternates: { canonical: route.kind === "commit" ? `/${name}/commit/${route.sha}` : `/${name}` },
    // Only one page per repo is indexed (09 §7): no map yet, or pinned to a commit, means noindex.
    ...(snap && route.kind !== "commit" ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title: `${name} · RepoMind`, description },
  };
}

export async function renderMapPage(params: Params, search: Search, kind: MapRoute["kind"]) {
  const route = await enforceCanonical(parseMapParams(params, kind), search);
  return <MapShell route={route} status={await loadMapStatus(route)} search={search} />;
}

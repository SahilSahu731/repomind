import type { ViewName } from "@repomind/viewer/state";

/** Repository tabs: Overview plus the viewer's views. Shared by the server shell and the client. */
export type RepoTab = "overview" | ViewName;

const VIEWS: readonly string[] = ["map", "outline", "cycles", "hotspots", "entries", "path"];

/** The tab a URL asks for: `?tab=overview`, else the viewer's `view` param; unknown means the map. */
export function tabFromSearch(get: (key: string) => string | null | undefined): RepoTab {
  if (get("tab") === "overview") return "overview";
  const view = get("view");
  return view && VIEWS.includes(view) ? (view as ViewName) : "map";
}

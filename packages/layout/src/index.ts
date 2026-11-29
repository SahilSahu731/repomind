import type { RepoGraph } from "@repomind/core";

/** Version of the layout algorithm; bumped when output for the same graph changes. */
export const LAYOUT_VERSION = 0;

/** Placeholder until S03: counts the top-level folders the aggregation step will start from. */
export function topLevelGroups(graph: Pick<RepoGraph, "files">): string[] {
  const groups = new Set<string>();
  for (const file of graph.files)
    groups.add(file.path.includes("/") ? file.path.slice(0, file.path.indexOf("/")) : ".");
  return [...groups].sort();
}

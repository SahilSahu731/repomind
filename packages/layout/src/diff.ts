import type { GraphDiff } from "@repomind/core/graph";
import type { LayoutDiff } from "./types";

/** The parts of a graph diff that diff mode draws. */
export function toLayoutDiff(diff: GraphDiff): LayoutDiff {
  return {
    files: { added: diff.files.added.map((f) => f.path), removed: diff.files.removed.map((f) => f.path) },
    edges: {
      added: diff.edges.added.map((e) => [e.from, e.to, e.flags] as const),
      removed: diff.edges.removed.map((e) => [e.from, e.to, e.flags] as const),
    },
    changedFiles: [
      ...new Set([...diff.files.changed.map((f) => f.path), ...diff.edges.changed.map((e) => e.from)]),
    ].sort(),
  };
}

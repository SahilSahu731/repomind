import type { FileKind } from "@repomind/core/graph";

/** Which kinds of files and edges the view leaves out (02 §9.1: tests, stories, and config are hidden by default). */
export interface HideOptions {
  tests?: boolean;
  stories?: boolean;
  config?: boolean;
  types?: boolean;
  generated?: boolean;
  assets?: boolean;
  /** Leave out external packages entirely. */
  packages?: boolean;
  /** Leave out edges whose every import is type-only. */
  typeOnlyEdges?: boolean;
}

export const DEFAULT_HIDE: Readonly<Required<HideOptions>> = Object.freeze({
  tests: true,
  stories: true,
  config: true,
  types: false,
  generated: false,
  assets: false,
  packages: false,
  typeOnlyEdges: false,
});

/**
 * The parts of a `GraphDiff` (05 §3.10) the diff view needs, keyed by path so
 * removed files (which are not in the head graph) can still be drawn.
 */
export interface LayoutDiff {
  files: { added: readonly string[]; removed: readonly string[] };
  edges: {
    added: ReadonlyArray<readonly [string, string, number]>;
    removed: ReadonlyArray<readonly [string, string, number]>;
  };
  changedFiles?: readonly string[];
}

export interface ViewState {
  /** Expanded folder paths. Leave undefined for the initial view (05 §4.1 step 2). */
  expanded?: Iterable<string>;
  /** Focus mode: a file or folder path; files within `depth` of it are shown. */
  focus?: string;
  /** Focus depth (1–5, default 1). */
  depth?: number;
  hide?: HideOptions;
  mode?: "overview" | "focus" | "diff";
  /** Show individual packages (top 30) instead of one "Packages" box. */
  packagesExpanded?: boolean;
  /** Required in diff mode. The graph passed alongside is the head graph. */
  diff?: LayoutDiff;
  /** Hard cap on visible nodes (default 600). */
  maxNodes?: number;
  /** Target item count for the initial view (default 60). */
  initialItems?: number;
}

export type VisibleNodeKind = "group" | "file" | "packages" | "package" | "more";
export type DiffState = "added" | "removed" | "changed";

export interface VisibleNode {
  /** `d:<dir>`, `f:<file>`, `p:*` (the Packages box), `p:<name>`, or `p:+more`. */
  id: string;
  kind: VisibleNodeKind;
  /** What the box shows: a folder name relative to its parent box, a file name, or a package name. */
  label: string;
  /** Folder path, file path, or package name. */
  path: string;
  /** Files: the parent folder path (shown muted). */
  sublabel?: string;
  /** Id of the expanded group that contains this node. */
  parent?: string;
  /** A group drawn as a container with its children inside. */
  expanded: boolean;
  /** Files inside a group, 1 for a file, importing files for a package, packages for the Packages box. */
  count: number;
  /** Group palette slot 0–7 (02 §3.2), or -1. */
  color: number;
  /** Index into `graph.files` (files only; absent for removed files in diff mode). */
  file?: number;
  fileKind?: FileKind;
  entry: boolean;
  hotspot: boolean;
  barrel: boolean;
  /** In a dependency cycle (a group: contains a file in a cycle). */
  cycle: boolean;
  diff?: DiffState;
}

export interface VisibleEdge {
  /** `${from}>${to}` */
  id: string;
  from: string;
  to: string;
  /** Number of file-level edges merged into this one. */
  count: number;
  /** Union of `EdgeFlags` over the merged edges. */
  flags: number;
  /** Every merged edge is type-only. */
  typeOnly: boolean;
  /** Every merged edge is a dynamic import. */
  dynamicOnly: boolean;
  /** Both ends of at least one merged edge are in the same cycle. */
  cycle: boolean;
  /** Diff mode: every merged edge was added (or removed). */
  diff?: "added" | "removed";
  /** Diff mode: at least one merged edge was added. */
  hasAdded?: boolean;
}

export interface VisibleGraph {
  nodes: VisibleNode[];
  edges: VisibleEdge[];
  /** Expanded folder paths after the cap was applied. */
  expanded: string[];
  /** Folders collapsed automatically to stay under the node cap (05 §4.1 step 6). */
  autoCollapsed: string[];
  /** Files left out by filters. */
  hiddenFiles: number;
  /** Packages folded into "+N more". */
  morePackages: number;
}

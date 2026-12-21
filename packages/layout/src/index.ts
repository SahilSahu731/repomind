/**
 * @repomind/layout — folders-first aggregation (05 §4.1) and ELK layout
 * (05 §4.2) for RepoMind graphs. Runs in browsers and Node.
 */
export { aggregate, visibleItemCount, type AggregateOptions } from "./aggregate";
export {
  clearLayoutCache,
  ELK_OPTIONS,
  elbow,
  layoutGraph,
  nodeSize,
  structuralKey,
  type Direction,
  type ElkLike,
  type Layout,
  type LayoutOptions,
  type PositionedBundle,
  type PositionedEdge,
  type PositionedNode,
} from "./elk";
export { FONT, groupWidth, NODE_SIZE, textWidth, truncateMiddle, type TextStyle } from "./measure";
export * from "./types";
export { toLayoutDiff } from "./diff";
export { createWorkerElk } from "./worker";
export { patchLayout, type PatchOptions } from "./patch";

/** Version of the layout algorithm; bumped when output for the same graph changes. */
export const LAYOUT_VERSION = 2;

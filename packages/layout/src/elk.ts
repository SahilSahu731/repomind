import type { ELK, ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import { groupWidth, NODE_SIZE } from "./measure";
import type { VisibleEdge, VisibleGraph, VisibleNode } from "./types";

/** ELK layered layout (05 §4.2, ADR-009). Deterministic: the input is sorted by id. */

export type Direction = "RIGHT" | "DOWN";

export interface PositionedNode extends VisibleNode {
  /** Absolute coordinates of the top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PositionedEdge extends VisibleEdge {
  /** Absolute polyline from the source box to the target box (start, bends, end). */
  points: Array<[number, number]>;
  /**
   * False when the ends sit in different folders and ELK did not route the edge: the line is a
   * plain elbow that may cross other boxes. Viewers draw the folder-level `bundles` instead and
   * show these only on demand. Absent means routed.
   */
  routed?: boolean;
}

/**
 * Imports between two boxes that sit side by side in the same container, standing in for the
 * file-level imports inside them (separate hierarchy only). Routed by ELK, so they never cross
 * boxes. `count` is the number of file-level imports, `members` their edge ids.
 */
export interface PositionedBundle {
  id: string;
  from: string;
  to: string;
  count: number;
  cycle: boolean;
  typeOnly: boolean;
  members: string[];
  points: Array<[number, number]>;
}

export interface Layout {
  width: number;
  height: number;
  direction: Direction;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  /** Folder-level stand-ins for imports between folders (separate hierarchy; empty otherwise). */
  bundles: PositionedBundle[];
}

/** Anything with ELK's `layout()` — the bundled build in Node, or a Web Worker build in browsers. */
export type ElkLike = Pick<ELK, "layout">;

export interface LayoutOptions {
  direction?: Direction;
  /** An ELK instance. Defaults to the bundled build, run in-process (Node). */
  elk?: ElkLike;
  /** Reuse layouts of structurally identical inputs (default true). */
  cache?: boolean;
  /**
   * `separate` (default) lays out each folder on its own, with cross-folder edges standing in as
   * edges between the sibling boxes that contain them, and draws those edges as elbows.
   * `include` lays out every level together (ELK INCLUDE_CHILDREN). RM-0302 measured `separate`
   * 3–7× faster and more readable on the benchmark repos; `include` misses the 500 ms budget
   * past ~150 nodes.
   */
  hierarchy?: "include" | "separate";
}
const ROOT = "root";

type Box = { x: number; y: number; width: number; height: number };

/** An orthogonal connector from the source box to the target box, for edges ELK did not route. */
export function elbow(from: Box, to: Box, direction: Direction): Array<[number, number]> {
  // Work in "flow" coordinates (u along the layout direction, v across it), then map back.
  const right = direction === "RIGHT";
  const u0 = (b: Box): number => (right ? b.x : b.y);
  const uLen = (b: Box): number => (right ? b.width : b.height);
  const vMid = (b: Box): number => (right ? b.y + b.height / 2 : b.x + b.width / 2);
  const pt = (u: number, v: number): [number, number] => (right ? [u, v] : [v, u]);
  const su = u0(from) + uLen(from);
  const sv = vMid(from);
  const tv = vMid(to);
  if (u0(to) >= su) {
    const tu = u0(to);
    const mid = (su + tu) / 2;
    return sv === tv ? [pt(su, sv), pt(tu, tv)] : [pt(su, sv), pt(mid, sv), pt(mid, tv), pt(tu, tv)];
  }
  // Backward edge: leave forward, come back, and enter the target from its far side.
  const tu = u0(to) + uLen(to);
  const out = Math.max(su, tu) + 12;
  return [pt(su, sv), pt(out, sv), pt(out, tv), pt(tu, tv)];
}

export const ELK_OPTIONS = {
  "elk.algorithm": "layered",
  "elk.hierarchyHandling": "INCLUDE_CHILDREN",
  "elk.layered.spacing.nodeNodeBetweenLayers": "64",
  "elk.spacing.nodeNode": "24",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
  // Speed (RM-0302 measurements, 05 §4.2): model-order tie-breaking cost 4× on dense graphs, and
  // thoroughness 1 with the greedy switch off keeps 300+ nodes under the 500 ms budget.
  // Determinism comes from the sorted input and the fixed seed.
  "elk.layered.thoroughness": "1",
  "elk.layered.crossingMinimization.greedySwitch.type": "OFF",
  // Edges into the same node share an entry point (bundled edges, 02 §9.2).
  "elk.layered.mergeEdges": "true",
  "elk.randomSeed": "1",
} as const;

const GROUP_PADDING = `[top=${NODE_SIZE.groupHeader},left=${NODE_SIZE.groupPadding},bottom=${NODE_SIZE.groupPadding},right=${NODE_SIZE.groupPadding}]`;

/** Fixed size of a leaf node; expanded containers are sized by ELK. */
export function nodeSize(node: VisibleNode): { width: number; height: number } {
  switch (node.kind) {
    case "file":
      return { width: NODE_SIZE.file.width, height: NODE_SIZE.file.height };
    case "package":
    case "more":
      return { width: NODE_SIZE.package.width, height: NODE_SIZE.package.height };
    case "packages":
    case "group":
      return { width: groupWidth(node.label, node.count), height: NODE_SIZE.group.height };
  }
}

const byId = <T extends { id: string }>(a: T, b: T): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** FNV-1a over the layout-relevant structure: the cache key (05 §4.2). */
export function structuralKey(visible: VisibleGraph, direction: Direction, hierarchyKey = "separate"): string {
  let h = 0x811c9dc5;
  const feed = (s: string): void => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  feed(direction);
  feed(hierarchyKey);
  for (const n of [...visible.nodes].sort(byId)) {
    const { width, height } = nodeSize(n);
    feed(`${n.id}|${n.parent ?? ""}|${n.expanded ? 1 : 0}|${width}x${height}`);
  }
  for (const e of [...visible.edges].sort(byId)) feed(e.id);
  return `${h.toString(16)}:${visible.nodes.length}:${visible.edges.length}`;
}

let defaultElk: Promise<ElkLike> | undefined;
async function bundledElk(): Promise<ElkLike> {
  // Loaded lazily so browser bundles that pass their own worker build never include it.
  defaultElk ??= import("elkjs/lib/elk.bundled.js").then((m) => {
    const Elk = (m.default ?? m) as unknown as new () => ELK;
    return new Elk();
  });
  return defaultElk;
}

const CACHE_SIZE = 32;
const cache = new Map<string, Layout>();

export function clearLayoutCache(): void {
  cache.clear();
}

export async function layoutGraph(visible: VisibleGraph, options: LayoutOptions = {}): Promise<Layout> {
  const direction = options.direction ?? "RIGHT";
  const useCache = options.cache !== false;
  const key = useCache ? structuralKey(visible, direction, options.hierarchy ?? "separate") : "";
  const cached = useCache ? cache.get(key) : undefined;
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return withData(cached, visible);
  }

  const elk = options.elk ?? (await bundledElk());
  const separate = options.hierarchy !== "include";
  const containerOptions = (): Record<string, string> =>
    separate
      ? {
          ...ELK_OPTIONS,
          "elk.direction": direction,
          "elk.hierarchyHandling": "SEPARATE_CHILDREN",
          "elk.padding": GROUP_PADDING,
        }
      : { "elk.padding": GROUP_PADDING };

  const elkNodes = new Map<string, ElkNode>();
  const rootChildren: ElkNode[] = [];
  const parentOf = new Map<string, string>();
  for (const n of [...visible.nodes].sort(byId)) {
    const node: ElkNode = { id: n.id };
    if (n.expanded) {
      node.children = [];
      node.layoutOptions = containerOptions();
    } else Object.assign(node, nodeSize(n));
    elkNodes.set(n.id, node);
    parentOf.set(n.id, n.parent ?? ROOT);
  }
  for (const n of [...visible.nodes].sort(byId)) {
    const parent = n.parent ? elkNodes.get(n.parent) : undefined;
    (parent?.children ?? rootChildren).push(elkNodes.get(n.id)!);
  }

  const rootEdges: ElkExtendedEdge[] = [];
  const bundleMembers = new Map<string, { from: string; to: string; edges: VisibleEdge[] }>();
  /** Separate mode: edges that ELK routes itself (both ends are siblings). Others get an elbow. */
  const routedByElk = new Set<string>();
  if (!separate) {
    for (const e of [...visible.edges].sort(byId)) {
      rootEdges.push({ id: e.id, sources: [e.from], targets: [e.to] });
      routedByElk.add(e.id);
    }
  } else {
    // Each container is laid out on its own. An edge between different containers becomes a
    // proxy edge between the two ancestors that are siblings, so layering still follows it.
    const chain = (id: string): string[] => {
      const out = [id];
      for (let p = parentOf.get(id); p !== undefined; p = parentOf.get(p)) out.push(p);
      return out;
    };
    const proxies = new Set<string>();
    for (const e of [...visible.edges].sort(byId)) {
      const up = chain(e.from);
      const down = chain(e.to);
      const shared = new Set(down);
      const lcaIndex = up.findIndex((x) => shared.has(x));
      const lca = up[lcaIndex]!;
      const a = up[lcaIndex - 1];
      const b = down[down.indexOf(lca) - 1];
      if (a === undefined || b === undefined || a === b) continue;
      const direct = a === e.from && b === e.to;
      const id = direct ? e.id : `proxy:${a}>${b}`;
      if (direct) routedByElk.add(e.id);
      else {
        const m = bundleMembers.get(id) ?? { from: a, to: b, edges: [] };
        m.edges.push(e);
        bundleMembers.set(id, m);
      }
      if (proxies.has(id)) continue;
      proxies.add(id);
      const edge: ElkExtendedEdge = { id, sources: [a], targets: [b] };
      if (lca === ROOT) rootEdges.push(edge);
      else (elkNodes.get(lca)!.edges ??= []).push(edge);
    }
  }

  const input: ElkNode = {
    id: ROOT,
    layoutOptions: {
      ...ELK_OPTIONS,
      "elk.direction": direction,
      ...(separate ? { "elk.hierarchyHandling": "SEPARATE_CHILDREN" } : {}),
    },
    children: rootChildren,
    edges: rootEdges,
  };
  const result: ElkNode = await elk.layout(input);

  // Absolute positions: ELK coordinates are relative to the parent node.
  const absolute = new Map<string, { x: number; y: number; width: number; height: number }>();
  absolute.set(ROOT, { x: 0, y: 0, width: result.width ?? 0, height: result.height ?? 0 });
  const allEdges: Array<{ edge: ElkExtendedEdge; container: string }> = (result.edges ?? []).map((edge) => ({
    edge,
    container: ROOT,
  }));
  const walk = (node: ElkNode, ox: number, oy: number): void => {
    for (const child of node.children ?? []) {
      const x = ox + (child.x ?? 0);
      const y = oy + (child.y ?? 0);
      absolute.set(child.id, { x, y, width: child.width ?? 0, height: child.height ?? 0 });
      for (const edge of child.edges ?? []) allEdges.push({ edge, container: child.id });
      walk(child, x, y);
    }
  };
  walk(result, 0, 0);

  const round = (v: number): number => Math.round(v * 10) / 10;
  const layoutNodes = placeNodes(visible, absolute);
  const pointsById = new Map<string, Array<[number, number]>>();
  for (const { edge, container } of allEdges) {
    if (!routedByElk.has(edge.id) && !bundleMembers.has(edge.id)) continue;
    // INCLUDE_CHILDREN reports the frame in `container`; SEPARATE_CHILDREN uses the owning node.
    const frameId = (edge as { container?: string }).container ?? container;
    const frame = absolute.get(frameId) ?? { x: 0, y: 0 };
    const points: Array<[number, number]> = [];
    for (const s of edge.sections ?? []) {
      for (const p of [s.startPoint, ...(s.bendPoints ?? []), s.endPoint])
        points.push([round(frame.x + p.x), round(frame.y + p.y)]);
    }
    pointsById.set(edge.id, points);
  }
  const layoutEdges: PositionedEdge[] = visible.edges.map((e) => {
    const points = routedByElk.has(e.id) ? pointsById.get(e.id) : undefined;
    if (points && points.length >= 2) return { ...e, points };
    return {
      ...e,
      ...(separate ? { routed: false } : {}),
      points: elbow(absolute.get(e.from)!, absolute.get(e.to)!, direction).map(([x, y]) => [
        round(x),
        round(y),
      ]),
    };
  });

  const bundles: PositionedBundle[] = [];
  for (const [id, m] of [...bundleMembers].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const points = pointsById.get(id) ?? elbow(absolute.get(m.from)!, absolute.get(m.to)!, direction);
    bundles.push({
      id,
      from: m.from,
      to: m.to,
      count: m.edges.reduce((sum, e) => sum + e.count, 0),
      cycle: m.edges.some((e) => e.cycle),
      typeOnly: m.edges.every((e) => e.typeOnly),
      members: m.edges.map((e) => e.id),
      points: points.map(([x, y]) => [round(x), round(y)]),
    });
  }

  const layout: Layout = {
    width: Math.ceil(result.width ?? 0),
    height: Math.ceil(result.height ?? 0),
    direction,
    nodes: layoutNodes,
    edges: layoutEdges,
    bundles,
  };
  if (useCache) {
    cache.set(key, layout);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  }
  return layout;
}

/** The visible nodes at these boxes (absolute coordinates), rounded to 0.1 px. */
export function placeNodes(
  visible: VisibleGraph,
  boxes: ReadonlyMap<string, { x: number; y: number; width: number; height: number }>,
): PositionedNode[] {
  const r = (v: number): number => Math.round(v * 10) / 10;
  return visible.nodes.map((n) => {
    const b = boxes.get(n.id)!;
    return { ...n, x: r(b.x), y: r(b.y), width: r(b.width), height: r(b.height) };
  });
}

/** A cached layout carries geometry only; re-attach the current view's node and edge data. */
function withData(layout: Layout, visible: VisibleGraph): Layout {
  const boxes = new Map(layout.nodes.map((n) => [n.id, n]));
  const lines = new Map(layout.edges.map((e) => [e.id, e.points]));
  const routedFlag = new Map(layout.edges.map((e) => [e.id, e.routed]));
  const edgeData = new Map(visible.edges.map((e) => [e.id, e]));
  const bundles = layout.bundles.map((b) => {
    const members = b.members.map((id) => edgeData.get(id)).filter((e): e is VisibleEdge => e !== undefined);
    return {
      ...b,
      count: members.reduce((sum, e) => sum + e.count, 0),
      cycle: members.some((e) => e.cycle),
      typeOnly: members.every((e) => e.typeOnly),
    };
  });
  return {
    ...layout,
    bundles,
    nodes: visible.nodes.map((n) => {
      const b = boxes.get(n.id)!;
      return { ...n, x: b.x, y: b.y, width: b.width, height: b.height };
    }),
    edges: visible.edges.map((e) => {
      const old = routedFlag.get(e.id);
      return { ...e, ...(old === false ? { routed: false } : {}), points: lines.get(e.id) ?? [] };
    }),
  };
}

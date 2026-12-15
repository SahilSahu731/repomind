import { elbow, nodeSize, placeNodes, type Layout, type PositionedBundle, type PositionedEdge } from "./elk";
import { NODE_SIZE } from "./measure";
import type { VisibleEdge, VisibleGraph, VisibleNode } from "./types";

/**
 * Incremental layout for the live map (RM-1811): apply a new visible graph to the previous layout
 * without running ELK. Boxes that still exist keep their positions, so the map never jumps while
 * an agent edits; new boxes go below their siblings (the containers around them grow and push
 * what lies below them down); removed boxes leave their space; edges keep their routes unless an
 * end moved. Returns null when the change is too large or structural (a folder opened or closed,
 * a box changed size or parent, many new boxes): the caller runs the full layout instead.
 */

export interface PatchOptions {
  /** Most new boxes placed incrementally (default 12). */
  maxNew?: number;
}

const GAP = 20;
const ROOT = "";
const round = (v: number): number => Math.round(v * 10) / 10;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function patchLayout(prev: Layout, visible: VisibleGraph, options: PatchOptions = {}): Layout | null {
  const maxNew = options.maxNew ?? 12;
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  const now = new Map(visible.nodes.map((n) => [n.id, n]));

  const added: VisibleNode[] = [];
  for (const n of visible.nodes) {
    const old = before.get(n.id);
    if (!old) {
      if (n.expanded) return null;
      added.push(n);
      continue;
    }
    if ((old.parent ?? ROOT) !== (n.parent ?? ROOT) || old.expanded !== n.expanded) return null;
    const sameText = old.label === n.label && old.count === n.count && old.kind === n.kind && old.sublabel === n.sublabel;
    if (!n.expanded && !sameText) {
      const size = nodeSize(n);
      if (size.width !== old.width || size.height !== old.height) return null;
    }
  }
  if (added.length > maxNew) return null;
  for (const old of prev.nodes) if (!now.has(old.id) && old.expanded) return null;

  // Geometry we can move: every surviving box, keyed by id.
  const boxes = new Map<string, Box>();
  for (const n of prev.nodes) if (now.has(n.id)) boxes.set(n.id, { x: n.x, y: n.y, width: n.width, height: n.height });
  const parentOf = new Map<string, string>(visible.nodes.map((n) => [n.id, n.parent ?? ROOT]));
  const kids = new Map<string, string[]>();
  for (const k of boxes.keys()) {
    const p = parentOf.get(k) ?? ROOT;
    const list = kids.get(p);
    if (list) list.push(k);
    else kids.set(p, [k]);
  }
  const childrenOf = (id: string): string[] => kids.get(id) ?? [];
  const descendants = (id: string): string[] => {
    const out: string[] = [];
    const stack = [id];
    while (stack.length) {
      const c = stack.pop()!;
      for (const k of childrenOf(c)) {
        out.push(k);
        stack.push(k);
      }
    }
    return out;
  };
  const moved = new Map<string, number>(); // id → total dy
  const shift = (id: string, dy: number): void => {
    for (const k of [id, ...descendants(id)]) {
      boxes.get(k)!.y += dy;
      moved.set(k, (moved.get(k) ?? 0) + dy);
    }
  };
  let width = prev.width;
  let height = prev.height;

  /** Grows `container` (or the canvas) by dy at its bottom, pushing everything below it down. */
  const grow = (container: string, dy: number): void => {
    if (dy <= 0) return;
    if (container === ROOT) {
      height += dy;
      return;
    }
    const box = boxes.get(container)!;
    const oldBottom = box.y + box.height;
    box.height += dy;
    moved.set(container, moved.get(container) ?? 0); // resized: redraw its edges
    const parent = parentOf.get(container) ?? ROOT;
    for (const k of childrenOf(parent)) {
      if (k === container) continue;
      const b = boxes.get(k)!;
      if (b.y >= oldBottom - 0.5) shift(k, dy);
    }
    grow(parent, dy);
  };

  for (const n of [...added].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const container = n.parent ?? ROOT;
    if (container !== ROOT && !boxes.has(container)) return null;
    const size = nodeSize(n);
    const siblings = childrenOf(container).map((k) => boxes.get(k)!);
    const frame: Box =
      container === ROOT ? { x: 0, y: 0, width, height } : boxes.get(container)!;
    const innerLeft = container === ROOT ? GAP : frame.x + NODE_SIZE.groupPadding;
    const innerTop = container === ROOT ? GAP : frame.y + NODE_SIZE.groupHeader;
    const innerRight = container === ROOT ? Infinity : frame.x + frame.width - NODE_SIZE.groupPadding;
    if (innerLeft + size.width > innerRight) return null;
    const lowest = siblings.reduce((m, b) => Math.max(m, b.y + b.height), innerTop - GAP);
    const left = siblings.length ? Math.min(...siblings.map((b) => b.x)) : innerLeft;
    const box: Box = { x: left, y: lowest + GAP, width: size.width, height: size.height };
    const innerBottom = container === ROOT ? height - GAP : frame.y + frame.height - NODE_SIZE.groupPadding;
    grow(container, box.y + box.height - innerBottom);
    boxes.set(n.id, box);
    const list = kids.get(container);
    if (list) list.push(n.id);
    else kids.set(container, [n.id]);
    moved.set(n.id, 0);
    if (container === ROOT) width = Math.max(width, box.x + box.width + GAP);
  }

  const nodes = placeNodes(visible, boxes);

  // Edges: keep a route whose ends didn't move (or moved together); otherwise draw an elbow.
  const oldEdges = new Map(prev.edges.map((e) => [e.id, e]));
  const reroute = (from: string, to: string, old: Array<[number, number]> | undefined): Array<[number, number]> => {
    const a = moved.get(from);
    const b = moved.get(to);
    if (old && old.length >= 2 && a === undefined && b === undefined) return old;
    if (old && old.length >= 2 && a !== undefined && a === b && boxes.get(from)!.height === before.get(from)?.height && boxes.get(to)!.height === before.get(to)?.height)
      return old.map(([x, y]) => [x, round(y + a)]);
    return elbow(boxes.get(from)!, boxes.get(to)!, prev.direction).map(([x, y]) => [round(x), round(y)]);
  };
  const edges: PositionedEdge[] = visible.edges.map((e) => {
    const old = oldEdges.get(e.id);
    const sameParent = (parentOf.get(e.from) ?? ROOT) === (parentOf.get(e.to) ?? ROOT);
    const routed = old ? old.routed : sameParent ? undefined : false;
    return { ...e, ...(routed === false ? { routed: false } : {}), points: reroute(e.from, e.to, old?.points) };
  });

  const oldBundles = new Map(prev.bundles.map((b) => [b.id, b]));
  const bundles = bundlesFor(visible, parentOf).map((m): PositionedBundle => {
    const old = oldBundles.get(m.id);
    return {
      id: m.id,
      from: m.from,
      to: m.to,
      count: m.edges.reduce((sum, e) => sum + e.count, 0),
      cycle: m.edges.some((e) => e.cycle),
      typeOnly: m.edges.every((e) => e.typeOnly),
      members: m.edges.map((e) => e.id),
      points: reroute(m.from, m.to, old?.points),
    };
  });

  return { width: Math.ceil(width), height: Math.ceil(height), direction: prev.direction, nodes, edges, bundles };
}

/** The folder-level stand-ins for edges whose ends sit in different containers (as `layoutGraph`). */
function bundlesFor(visible: VisibleGraph, parentOf: Map<string, string>): Array<{ id: string; from: string; to: string; edges: VisibleEdge[] }> {
  const chain = (id: string): string[] => {
    const out = [id];
    for (let p = parentOf.get(id); p !== undefined && p !== ROOT; p = parentOf.get(p)) out.push(p);
    out.push(ROOT);
    return out;
  };
  const members = new Map<string, { id: string; from: string; to: string; edges: VisibleEdge[] }>();
  for (const e of [...visible.edges].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const up = chain(e.from);
    const down = chain(e.to);
    const shared = new Set(down);
    const i = up.findIndex((x) => shared.has(x));
    const a = up[i - 1];
    const b = down[down.indexOf(up[i]!) - 1];
    if (a === undefined || b === undefined || a === b || (a === e.from && b === e.to)) continue;
    const id = `proxy:${a}>${b}`;
    const m = members.get(id) ?? { id, from: a, to: b, edges: [] };
    m.edges.push(e);
    members.set(id, m);
  }
  return [...members.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
}

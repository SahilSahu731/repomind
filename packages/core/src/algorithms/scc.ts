import { EdgeFlags, type FileEdge } from "../graph/types";

/**
 * Cycles as strongly connected components, using an iterative Tarjan's
 * algorithm (no recursion limits). Keeps components of size ≥ 2 plus
 * self-loops; type-only edges are ignored unless `includeTypeOnly`. Members
 * are sorted, and the list is sorted by first member (05 §2, §3.8).
 */
export function findCycles(
  nodeCount: number,
  edges: readonly FileEdge[],
  includeTypeOnly = false,
): number[][] {
  const offsets = new Uint32Array(nodeCount + 1);
  const kept: FileEdge[] = includeTypeOnly ? [...edges] : edges.filter((e) => !(e[2] & EdgeFlags.TYPE_ONLY));
  for (const [from] of kept) offsets[from + 1]!++;
  for (let i = 0; i < nodeCount; i++) offsets[i + 1]! += offsets[i]!;
  const targets = new Uint32Array(kept.length);
  const fill = offsets.slice(0, nodeCount);
  const selfLoop = new Uint8Array(nodeCount);
  for (const [from, to] of kept) {
    targets[fill[from]!++] = to;
    if (from === to) selfLoop[from] = 1;
  }

  const UNVISITED = -1;
  const index = new Int32Array(nodeCount).fill(UNVISITED);
  const low = new Int32Array(nodeCount);
  const onStack = new Uint8Array(nodeCount);
  const stack: number[] = [];
  const callNode: number[] = [];
  const callEdge: number[] = [];
  const components: number[][] = [];
  let counter = 0;

  for (let start = 0; start < nodeCount; start++) {
    if (index[start] !== UNVISITED) continue;
    callNode.push(start);
    callEdge.push(offsets[start]!);
    index[start] = low[start] = counter++;
    stack.push(start);
    onStack[start] = 1;
    while (callNode.length > 0) {
      const v = callNode[callNode.length - 1]!;
      const e = callEdge[callEdge.length - 1]!;
      if (e < offsets[v + 1]!) {
        callEdge[callEdge.length - 1] = e + 1;
        const w = targets[e]!;
        if (index[w] === UNVISITED) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          callNode.push(w);
          callEdge.push(offsets[w]!);
        } else if (onStack[w]) {
          low[v] = Math.min(low[v]!, index[w]!);
        }
        continue;
      }
      callNode.pop();
      callEdge.pop();
      if (callNode.length > 0) {
        const parent = callNode[callNode.length - 1]!;
        low[parent] = Math.min(low[parent]!, low[v]!);
      }
      if (low[v] === index[v]) {
        const component: number[] = [];
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = 0;
          component.push(w);
        } while (w !== v);
        if (component.length > 1 || selfLoop[v]) components.push(component.sort((a, b) => a - b));
      }
    }
  }
  return components.sort((a, b) => a[0]! - b[0]!);
}

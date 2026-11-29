import { describe, expect, it } from "vitest";
import { budget } from "../../test/helpers";
import type { FileEdge } from "../graph/types";
import { findCycles } from "./scc";

describe("findCycles", () => {
  it("finds components of size ≥ 2 and self-loops, sorted", () => {
    const edges: FileEdge[] = [
      [0, 1, 1],
      [1, 2, 1],
      [2, 0, 1],
      [3, 3, 1],
      [4, 5, 1],
      [5, 6, 1],
      [6, 5, 1],
    ];
    expect(findCycles(7, edges)).toEqual([[0, 1, 2], [3], [5, 6]]);
  });

  it("ignores type-only edges unless asked", () => {
    const edges: FileEdge[] = [
      [0, 1, 1 | 8],
      [1, 0, 1 | 8],
    ];
    expect(findCycles(2, edges)).toEqual([]);
    expect(findCycles(2, edges, true)).toEqual([[0, 1]]);
  });

  it("handles a 100,000-edge graph in under 200 ms without stack overflow", () => {
    const n = 50_000;
    const edges: FileEdge[] = [];
    for (let i = 0; i < n; i++) edges.push([i, (i + 1) % n, 1]);
    for (let i = 0; i < n; i++) edges.push([i, (i * 7 + 3) % n, 1]);
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const start = performance.now();
    const cycles = findCycles(n, edges);
    const elapsed = performance.now() - start;
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toHaveLength(n);
    expect(elapsed).toBeLessThan(budget(200));
  });
});

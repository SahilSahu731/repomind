import fs from "node:fs";
import path from "node:path";
import type { DependencyGraph, FileNode, GraphEdge, GraphNode } from "@/types";

const IMPORT_PATTERNS: Array<[GraphEdge["type"], RegExp]> = [
  ["import", /\b(?:import|export)\s+(?:type\s+)?(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}|\*\s*(?:as\s+[\w$]+)?)?\s*from\s*["']([^"'\n]+)["']/g],
  ["import", /\bimport\s*["']([^"'\n]+)["']/g],
  ["dynamic", /\bimport\s*\(\s*["']([^"'\n]+)["']\s*\)/g],
  ["require", /\brequire\s*\(\s*["']([^"'\n]+)["']\s*\)/g],
];

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"];

export async function buildDependencyGraph(flatFiles: FileNode[], rootDir: string): Promise<DependencyGraph> {
  const nodes: GraphNode[] = flatFiles.map((file) => ({
    id: file.path,
    path: file.path,
    name: file.name,
    extension: file.extension,
    lines: file.lines,
    inDegree: 0,
    outDegree: 0,
    directory: file.path.includes("/") ? file.path.split("/")[0] : "root",
  }));
  const nodeMap = new Map(nodes.map((node) => [node.path, node]));
  const edges: GraphEdge[] = [];
  const neighbors = new Map(nodes.map((node) => [node.path, new Set<string>()]));

  for (const source of nodes) {
    if (!SOURCE_EXTENSIONS.includes(source.extension)) continue;
    const content = fs.readFileSync(path.join(rootDir, source.path), "utf8");
    for (const [type, pattern] of IMPORT_PATTERNS) {
      const seen = new Set<string>();
      for (const match of content.matchAll(pattern)) {
        const target = resolveImportPath(match[1], source.path, nodeMap);
        if (!target || seen.has(target.path)) continue;
        seen.add(target.path);
        edges.push({ source: source.path, target: target.path, type });
        source.outDegree++;
        target.inDegree++;
        neighbors.get(source.path)!.add(target.path);
        neighbors.get(target.path)!.add(source.path);
      }
    }
  }

  const remaining = new Set(nodeMap.keys());
  let components = 0;
  for (const node of nodes) {
    if (!remaining.delete(node.path)) continue;
    components++;
    const stack = [node.path];
    while (stack.length) {
      for (const neighbor of neighbors.get(stack.pop()!)!) {
        if (remaining.delete(neighbor)) stack.push(neighbor);
      }
    }
  }

  return {
    nodes, edges,
    stats: {
      totalNodes: nodes.length, totalEdges: edges.length,
      avgDegree: nodes.length ? (edges.length * 2) / nodes.length : 0, components,
    },
  };
}

function resolveImportPath(raw: string, currentFile: string, nodes: Map<string, GraphNode>) {
  let bases: string[];
  if (raw.startsWith("./") || raw.startsWith("../")) {
    bases = [path.posix.join(path.posix.dirname(currentFile), raw)];
  } else if (raw.startsWith("@/") || raw.startsWith("~/")) {
    const suffix = raw.slice(2);
    bases = [path.posix.join("src", suffix), path.posix.normalize(suffix)];
  } else {
    return undefined;
  }

  for (const base of bases) {
    const exact = nodes.get(base);
    if (exact) return exact;
    for (const ext of [...SOURCE_EXTENSIONS, ".json"]) {
      const resolved = nodes.get(base + ext) ?? nodes.get(path.posix.join(base, "index" + ext));
      if (resolved) return resolved;
    }
  }
  return undefined;
}

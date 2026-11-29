import { repoGraphSchema } from "./schema";
import { EdgeFlags, FileFlags, type RepoGraph } from "./types";

/** Thrown by `validateGraph` when a graph breaks the schema or an invariant (05 §2). */
export class GraphValidationError extends Error {
  override readonly name = "GraphValidationError";
  constructor(readonly issues: string[]) {
    super(
      `Invalid RepoMind graph:\n- ${issues.slice(0, 20).join("\n- ")}${issues.length > 20 ? `\n- …and ${issues.length - 20} more` : ""}`,
    );
  }
}

const TYPE_ONLY_COMPATIBLE = EdgeFlags.STATIC | EdgeFlags.REEXPORT;
const TYPE_ONLY_INCOMPATIBLE = EdgeFlags.DYNAMIC | EdgeFlags.REQUIRE | EdgeFlags.SIDE_EFFECT;

function compareBytes(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Checks the schema and every invariant in 05 §2, returning the graph typed.
 * Used in tests and by the worker before upload.
 */
export function validateGraph(graph: unknown): RepoGraph {
  const parsed = repoGraphSchema.safeParse(graph);
  if (!parsed.success) {
    throw new GraphValidationError(
      parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    );
  }
  const g = parsed.data as RepoGraph;
  const issues: string[] = [];
  const n = g.files.length;
  const p = g.packages.length;
  const fileIndex = (i: number, where: string): void => {
    if (i >= n) issues.push(`${where}: file index ${i} out of range (${n} files)`);
  };

  // 1. Sorted, unique paths; valid indices everywhere.
  for (let i = 1; i < n; i++) {
    if (compareBytes(g.files[i - 1]!.path, g.files[i]!.path) >= 0) {
      issues.push(`files[${i}]: path "${g.files[i]!.path}" is not strictly after "${g.files[i - 1]!.path}"`);
    }
  }
  for (let i = 1; i < p; i++) {
    if (compareBytes(g.packages[i - 1]!.name, g.packages[i]!.name) >= 0) {
      issues.push(
        `packages[${i}]: name "${g.packages[i]!.name}" is not strictly after "${g.packages[i - 1]!.name}"`,
      );
    }
  }
  for (let i = 1; i < g.workspaces.length; i++) {
    if (compareBytes(g.workspaces[i - 1]!.dir, g.workspaces[i]!.dir) >= 0)
      issues.push(`workspaces[${i}]: not sorted by dir`);
  }
  g.files.forEach((f, i) => {
    if (f.workspace !== undefined && f.workspace >= g.workspaces.length)
      issues.push(`files[${i}].workspace out of range`);
  });

  // 2. Edges: valid, sorted, unique pairs.  3. TYPE_ONLY combinations.
  const checkEdges = (edges: Array<[number, number, number]>, label: string, targetCount: number): void => {
    edges.forEach(([from, to, flags], i) => {
      fileIndex(from, `${label}[${i}]`);
      if (to >= targetCount) issues.push(`${label}[${i}]: target index ${to} out of range`);
      if (flags === 0) issues.push(`${label}[${i}]: flags must not be 0`);
      if (flags & EdgeFlags.TYPE_ONLY) {
        if (!(flags & TYPE_ONLY_COMPATIBLE))
          issues.push(`${label}[${i}]: TYPE_ONLY without STATIC or REEXPORT`);
        if (flags & TYPE_ONLY_INCOMPATIBLE)
          issues.push(`${label}[${i}]: TYPE_ONLY with DYNAMIC, REQUIRE, or SIDE_EFFECT`);
      }
      if (i > 0) {
        const [pf, pt] = edges[i - 1]!;
        if (pf > from || (pf === from && pt >= to))
          issues.push(`${label}[${i}]: not sorted by [from, to] or duplicate pair`);
      }
    });
  };
  checkEdges(g.edges, "edges", n);
  checkEdges(g.packageEdges, "packageEdges", p);

  // Self-imports must appear as single-member cycles (when not type-only).
  const cycleKeys = new Set(g.cycles.map((c) => c.join(",")));
  for (const [from, to, flags] of g.edges) {
    if (from === to && !(flags & EdgeFlags.TYPE_ONLY) && !cycleKeys.has(String(from))) {
      issues.push(`edges: self-import of file ${from} is missing from cycles`);
    }
  }
  g.cycles.forEach((cycle, i) => {
    cycle.forEach((f, j) => {
      fileIndex(f, `cycles[${i}]`);
      if (j > 0 && cycle[j - 1]! >= f) issues.push(`cycles[${i}]: members not sorted`);
    });
    if (i > 0 && g.cycles[i - 1]![0]! >= cycle[0]!)
      issues.push(`cycles[${i}]: list not sorted by first index`);
  });

  // 4. ENTRY flag ⇔ entryPoints.
  const entrySet = new Set<number>();
  g.entryPoints.forEach((e, i) => {
    fileIndex(e.file, `entryPoints[${i}]`);
    if (i > 0 && g.entryPoints[i - 1]!.file >= e.file)
      issues.push(`entryPoints[${i}]: not sorted by file or duplicate`);
    entrySet.add(e.file);
  });
  g.files.forEach((f, i) => {
    if (Boolean(f.flags & FileFlags.ENTRY) !== entrySet.has(i))
      issues.push(`files[${i}]: ENTRY flag does not match entryPoints`);
  });
  g.diagnostics.unresolved.forEach((d, i) => fileIndex(d.file, `diagnostics.unresolved[${i}]`));
  g.importSites?.forEach((s, i) => {
    fileIndex(s.file, `importSites[${i}]`);
    if (s.to !== undefined) fileIndex(s.to, `importSites[${i}].to`);
    if (s.pkg !== undefined && s.pkg >= p) issues.push(`importSites[${i}].pkg out of range`);
  });

  // 5. Summary counts match the arrays.
  const s = g.summary;
  const expect = (name: string, actual: number, expected: number): void => {
    if (actual !== expected) issues.push(`summary.${name} is ${actual}, expected ${expected}`);
  };
  expect("files", s.files, n);
  expect("sourceFiles", s.sourceFiles, g.files.filter((f) => f.kind === "source").length);
  expect("edges", s.edges, g.edges.length);
  expect("packages", s.packages, p);
  expect("cycles", s.cycles, g.cycles.length);
  expect("entryPoints", s.entryPoints, g.entryPoints.length);
  expect(
    "loc",
    s.loc,
    g.files.reduce((sum, f) => sum + f.loc, 0),
  );
  const languages: Record<string, number> = {};
  for (const f of g.files) languages[f.lang] = (languages[f.lang] ?? 0) + 1;
  for (const key of new Set([...Object.keys(languages), ...Object.keys(s.languages)])) {
    expect(`languages.${key}`, s.languages[key as keyof typeof s.languages] ?? 0, languages[key] ?? 0);
  }
  for (let i = 1; i < s.frameworks.length; i++) {
    if (compareBytes(s.frameworks[i - 1]!, s.frameworks[i]!) >= 0)
      issues.push("summary.frameworks not sorted/unique");
  }

  if (issues.length > 0) throw new GraphValidationError(issues);
  return g;
}

/**
 * Token-budgeted overview (RM-1806, 05 §14): the first thing an agent needs about a repository —
 * what it is, its areas and layers, its core files, entry points, packages and cycles — in as few
 * tokens as possible. Deterministic: the same graph and budget always give the same text.
 */
import { findCycles } from "../algorithms/scc";
import { EdgeFlags, type EntryReason, type FileEdge, type RepoGraph } from "../graph/types";
import { createIndex, hotspots, type GraphIndex } from "./index";

/**
 * A top-level part of the repository: a workspace package, or a folder under the main source
 * folder of everything else (e.g. `src/vs/editor` when nearly all code is under `src/vs`).
 */
export interface Area {
  /** Folder path, or "(root)" for files at the top of the repository. */
  dir: string;
  /** Code files (everything but assets). */
  files: number;
  loc: number;
  /** Areas this one imports (value imports only), most imports first. */
  imports: Array<{ area: string; count: number }>;
  /** Biggest sub-folders, most files first (at most 3). */
  keyFolders: Array<{ dir: string; files: number }>;
}

export interface RepoAreas {
  /** Most code files first. */
  areas: Area[];
  /** Index into `areas` for each file of the graph (-1 for assets). */
  areaOf: Int32Array;
  /**
   * Inferred layers, bottom (imports no other area) to top. Each layer lists area dirs; areas that
   * import each other land in the same layer and are listed in `cyclic`.
   */
  layers: string[][];
  /** Groups of areas that import each other (directly or indirectly). */
  cyclic: string[][];
  /** Areas with no imports to or from other areas; not part of `layers`. */
  standalone: string[];
}

export const ROOT_AREA = "(root)";

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const parentDir = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const isCode = (kind: string) => kind !== "asset";

/** The folder under which one child holds most code: "src", "src/vs", … ("" when none dominates). */
function mainFolder(paths: string[]): string {
  let base = "";
  for (let depth = 0; depth < 4; depth++) {
    const prefix = base ? `${base}/` : "";
    const counts = new Map<string, number>();
    let total = 0;
    for (const p of paths) {
      if (!p.startsWith(prefix)) continue;
      total++;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash > 0) counts.set(rest.slice(0, slash), (counts.get(rest.slice(0, slash)) ?? 0) + 1);
    }
    const [top, n] = [...counts].sort((a, b) => b[1] - a[1] || compare(a[0], b[0]))[0] ?? ["", 0];
    // Descend only into a folder that clearly is "the code", and only if it has sub-folders itself.
    if (!top || n < total * 0.7) break;
    const next = prefix + top;
    if (!paths.some((p) => p.startsWith(`${next}/`) && p.slice(next.length + 1).includes("/"))) break;
    base = next;
  }
  return base;
}

/** Splits the repository into areas and infers their layers. */
export function repoAreas(graph: RepoGraph): RepoAreas {
  const wsDirs = graph.workspaces.map((w) => w.dir);
  const inWorkspace = (f: RepoGraph["files"][number]) =>
    f.workspace !== undefined && wsDirs[f.workspace] !== "";
  // Workspace packages are areas of their own; the rest is split under its main folder.
  const base = mainFolder(graph.files.filter((f) => isCode(f.kind) && !inWorkspace(f)).map((f) => f.path));

  const areaDirOf = (i: number): string => {
    const f = graph.files[i]!;
    const ws = f.workspace !== undefined ? wsDirs[f.workspace] : undefined;
    if (ws) return ws;
    // Split at the deepest level of the main folder's path that contains the file, so siblings
    // of the main folder (src/ui next to src/lib) stay areas of their own.
    const p = f.path;
    for (let dir = base; dir; dir = parentDir(dir)) {
      if (!p.startsWith(`${dir}/`)) continue;
      const rest = p.slice(dir.length + 1);
      return rest.includes("/") ? `${dir}/${rest.slice(0, rest.indexOf("/"))}` : dir;
    }
    return p.includes("/") ? p.slice(0, p.indexOf("/")) : ROOT_AREA;
  };

  // Areas and their sizes.
  const stats = new Map<string, { files: number; loc: number; sub: Map<string, number> }>();
  const fileArea: string[] = [];
  graph.files.forEach((f, i) => {
    if (!isCode(f.kind)) return;
    const dir = areaDirOf(i);
    fileArea[i] = dir;
    let s = stats.get(dir);
    if (!s) stats.set(dir, (s = { files: 0, loc: 0, sub: new Map() }));
    s.files++;
    s.loc += f.loc;
    const inner = dir === ROOT_AREA ? f.path : f.path.slice(dir.length + 1);
    const folder = parentDir(inner);
    if (folder) {
      // Key folders: up to two levels deep inside the area ("src/components").
      const key = folder.split("/").slice(0, 2).join("/");
      s.sub.set(key, (s.sub.get(key) ?? 0) + 1);
    }
  });
  const dirs = [...stats.keys()].sort((a, b) => stats.get(b)!.files - stats.get(a)!.files || compare(a, b));
  const indexOf = new Map(dirs.map((d, i) => [d, i]));
  const areaOf = new Int32Array(graph.files.length).fill(-1);
  fileArea.forEach((d, i) => {
    if (d !== undefined) areaOf[i] = indexOf.get(d)!;
  });

  // Imports between areas (value imports; types don't shape runtime layering).
  const between = new Map<number, number>();
  const n = dirs.length;
  for (const [from, to, flags] of graph.edges) {
    if (flags & EdgeFlags.TYPE_ONLY) continue;
    const a = areaOf[from]!;
    const b = areaOf[to]!;
    if (a < 0 || b < 0 || a === b) continue;
    between.set(a * n + b, (between.get(a * n + b) ?? 0) + 1);
  }
  const areaEdges: FileEdge[] = [...between.keys()]
    .map((k) => [Math.floor(k / n), k % n, EdgeFlags.STATIC] as FileEdge)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);

  const areas: Area[] = dirs.map((dir, i) => {
    const s = stats.get(dir)!;
    return {
      dir,
      files: s.files,
      loc: s.loc,
      imports: areaEdges
        .filter((e) => e[0] === i)
        .map((e) => ({ area: dirs[e[1]]!, count: between.get(i * n + e[1])! }))
        .sort((x, y) => y.count - x.count || compare(x.area, y.area)),
      keyFolders: [...s.sub]
        .map(([d, files]) => ({ dir: dir === ROOT_AREA ? d : `${dir}/${d}`, files }))
        .sort((x, y) => y.files - x.files || compare(x.dir, y.dir))
        .slice(0, 3),
    };
  });

  // Layers: condense mutual imports, then level = 1 + highest level imported.
  const groups = findCycles(n, areaEdges, true);
  const component = Array.from({ length: n }, (_, i) => i);
  for (const g of groups) for (const a of g) component[a] = g[0]!;
  const deps = new Map<number, Set<number>>();
  for (const [a, b] of areaEdges) {
    const ca = component[a]!;
    const cb = component[b]!;
    if (ca === cb) continue;
    if (!deps.has(ca)) deps.set(ca, new Set());
    deps.get(ca)!.add(cb);
  }
  const level = new Map<number, number>();
  const levelOf = (c: number): number => {
    const known = level.get(c);
    if (known !== undefined) return known;
    level.set(c, 0); // condensed graph is acyclic; this only guards against surprises
    let l = 0;
    for (const d of deps.get(c) ?? []) l = Math.max(l, levelOf(d) + 1);
    level.set(c, l);
    return l;
  };
  const connected = new Set(areaEdges.flatMap(([a, b]) => [a, b]));
  const layers: string[][] = [];
  const standalone: string[] = [];
  dirs.forEach((dir, i) => {
    if (!connected.has(i)) {
      standalone.push(dir);
      return;
    }
    const l = levelOf(component[i]!);
    (layers[l] ??= []).push(dir);
  });
  for (const layer of layers) layer.sort(compare);
  standalone.sort(compare);

  return {
    areas,
    areaOf,
    layers: layers.filter(Boolean),
    cyclic: groups.map((g) => g.map((i) => dirs[i]!).sort(compare)).sort((a, b) => compare(a[0]!, b[0]!)),
    standalone,
  };
}

export interface OverviewOptions {
  /** Token budget, estimated as characters / 4. Default 2,000; minimum 100. */
  budgetTokens?: number;
  /** Reuse an index built for the same graph. */
  index?: GraphIndex;
  /** Heading; defaults to owner/repo for GitHub graphs, else "Repository overview". */
  title?: string;
}

export interface Overview {
  text: string;
  /** Estimated tokens of `text` (characters / 4, rounded up). */
  tokens: number;
  /** Lines left out to fit the budget. */
  omitted: number;
}

export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

/** 12345 → "12,345", independent of locale. */
function num(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${num(n)} ${n === 1 ? one : many}`;
}

/** Shortens a folder to at most four segments for grouping. */
const short = (dir: string) => dir.split("/").slice(0, 4).join("/") || ROOT_AREA;

/** "a.ts ↔ b.ts", or for big cycles "247 files under src/x: a/b.ts, c.ts, … ". Paths are sorted. */
function cycleText(paths: string[]): string {
  if (paths.length === 1) return `${paths[0]} (imports itself)`;
  let common = parentDir(paths[0]!);
  while (common && !paths.every((p) => p.startsWith(`${common}/`))) common = parentDir(common);
  const rel = (p: string) => (common ? p.slice(common.length + 1) : p);
  const where = common ? ` under ${common}` : "";
  if (paths.length <= 3) return `${common ? `${common}/: ` : ""}${paths.map(rel).join(" ↔ ")}`;
  return `${paths.length} files${where}: ${paths.slice(0, 3).map(rel).join(", ")}, …`;
}

type Section = "summary" | "layers" | "areas" | "core" | "entries" | "packages" | "cycles" | "issues";
const SECTIONS: Array<[Section, string | null]> = [
  ["summary", null],
  ["layers", "Layers (bottom → top; each imports only from layers below it)"],
  ["areas", "Areas (files, lines, what they import)"],
  ["core", "Core files (most imported)"],
  ["entries", "Entry points"],
  ["packages", "Packages (source files importing them)"],
  ["cycles", "Import cycles"],
  ["issues", "Unresolved imports"],
];

interface Item {
  section: Section;
  /** Lower is more important. */
  tier: number;
  /** Position within the section. */
  order: number;
  text: string;
}

/** Describes a repository's structure within a token budget, most important facts first. */
export function overview(graph: RepoGraph, options: OverviewOptions = {}): Overview {
  const budget = Math.max(100, options.budgetTokens ?? 2000) * 4;
  const ix = options.index ?? createIndex(graph);
  const { areas, layers, cyclic, standalone } = repoAreas(graph);
  // "src" next to "src/app" only holds the files directly in src/: say so.
  const label = (dir: string) =>
    areas.some((a) => a.dir.startsWith(`${dir}/`)) ? `${dir} (top level)` : dir;
  const items: Item[] = [];
  const add = (section: Section, tier: number, text: string) =>
    items.push({ section, tier, order: items.filter((i) => i.section === section).length, text });
  const path = (i: number) => graph.files[i]!.path;

  // Summary.
  const s = graph.summary;
  const name =
    options.title ??
    (graph.source.owner && graph.source.repo
      ? `${graph.source.owner}/${graph.source.repo}`
      : "Repository overview");
  add("summary", 0, `# ${name}`);
  const langs = Object.entries(s.languages)
    .filter(([l]) => l !== "asset" && l !== "other")
    .sort((a, b) => b[1]! - a[1]! || compare(a[0], b[0]))
    .slice(0, 4)
    .map(([l, c]) => `${l} ${Math.round((100 * c!) / Math.max(1, s.files))}%`);
  const facts = [
    plural(s.files, "file"),
    `${num(s.sourceFiles)} source`,
    plural(s.loc, "line"),
    langs.join(", "),
    s.frameworks.length ? `frameworks: ${s.frameworks.join(", ")}` : "",
    graph.workspaces.length ? plural(graph.workspaces.length, "workspace") : "",
    s.truncated ? "TRUNCATED: a size limit was hit" : "",
  ].filter(Boolean);
  add("summary", 0, facts.join(" · "));

  // Layers.
  if (areas.length > 1) {
    const cyclicSet = new Set(cyclic.flat());
    layers.forEach((layer, l) => {
      const names = layer.map((d) => (cyclicSet.has(d) ? `${label(d)}*` : label(d)));
      const shown = names.slice(0, 8).join(", ") + (names.length > 8 ? `, … ${names.length - 8} more` : "");
      add("layers", 1, `L${l}: ${shown}`); // a layer list with gaps would mislead
    });
    if (cyclic.length)
      add("layers", 2, `* import each other: ${cyclic.map((g) => g.map(label).join(" ↔ ")).join("; ")}`);
    if (standalone.length) {
      const shown = standalone.slice(0, 8).map(label).join(", ");
      const more = standalone.length > 8 ? `, … ${standalone.length - 8} more` : "";
      add("layers", 3, `Standalone (no imports to or from other areas): ${shown}${more}`);
    }
  }

  // Areas: the biggest first; their imports and key folders cost more and come later.
  areas.forEach((a, i) => {
    const imports = a.imports
      .slice(0, 3)
      .map((x) => `${label(x.area)} (${num(x.count)})`)
      .join(", ");
    const head = `${label(a.dir)} — ${plural(a.files, "file")}, ${plural(a.loc, "line")}`;
    add("areas", i < 8 ? 1 : 3, imports ? `${head}; imports ${imports}` : head);
  });

  // Core files.
  hotspots(ix, 15).forEach((h, i) => {
    add("core", i < 5 ? 1 : i < 10 ? 2 : 3, `${path(h.file)} — ${plural(h.fanIn, "importer")}`);
  });

  // Entry points, grouped by their first reason; files with no dependents go last as a count.
  const byReason = new Map<EntryReason, number[]>();
  for (const e of graph.entryPoints) {
    const reason = e.reasons.find((r) => r !== "no-dependents") ?? "no-dependents";
    if (!byReason.has(reason)) byReason.set(reason, []);
    byReason.get(reason)!.push(e.file);
  }
  const reasons = [...byReason.keys()].sort(
    (a, b) =>
      Number(a === "no-dependents") - Number(b === "no-dependents") ||
      byReason.get(b)!.length - byReason.get(a)!.length ||
      compare(a, b),
  );
  reasons.forEach((reason, i) => {
    const files = byReason.get(reason)!;
    const tier = reason === "no-dependents" ? 3 : i < 4 ? 1 : 2;
    if (reason === "no-dependents") {
      add("entries", tier, `${plural(files.length, "file")} nothing imports (scripts, tests, dead code?)`);
    } else if (files.length <= 3) {
      add("entries", tier, `${reason}: ${files.map(path).join(", ")}`);
    } else {
      const dirs = new Map<string, number>();
      for (const f of files) {
        const d = short(parentDir(path(f)));
        dirs.set(d, (dirs.get(d) ?? 0) + 1);
      }
      const top = [...dirs]
        .filter(([, c]) => c > 1)
        .sort((a, b) => b[1] - a[1] || compare(a[0], b[0]))
        .slice(0, 3)
        .map(([d, c]) => `${d} (${c})`);
      const where =
        dirs.size === 1
          ? `in ${[...dirs.keys()][0]}`
          : `across ${plural(dirs.size, "folder")}${top.length ? `, most in ${top.join(", ")}` : `, e.g. ${files.slice(0, 2).map(path).join(", ")}`}`;
      add("entries", tier, `${reason}: ${plural(files.length, "file")} ${where}`);
    }
  });

  // Packages: npm packages by how many source files import them (tests and config would rank
  // tooling first); built-ins on one line.
  const users = new Map<number, number>();
  for (const [from, pkg] of graph.packageEdges)
    if (graph.files[from]!.kind === "source") users.set(pkg, (users.get(pkg) ?? 0) + 1);
  const ranked = [...users]
    .filter(([p]) => graph.packages[p]!.kind === "npm")
    .sort((a, b) => b[1] - a[1] || compare(graph.packages[a[0]]!.name, graph.packages[b[0]]!.name));
  ranked.slice(0, 20).forEach(([p, count], i) => {
    add("packages", i < 6 ? 1 : i < 12 ? 2 : 3, `${graph.packages[p]!.name} (${num(count)})`);
  });
  const builtins = [...users]
    .filter(([p]) => graph.packages[p]!.kind === "builtin")
    .sort((a, b) => b[1] - a[1] || compare(graph.packages[a[0]]!.name, graph.packages[b[0]]!.name));
  if (builtins.length) {
    const names = builtins.slice(0, 8).map(([p]) => graph.packages[p]!.name.replace(/^node:/, ""));
    add("packages", 2, `node built-ins: ${names.join(", ")}${builtins.length > 8 ? ", …" : ""}`);
  }

  // Cycles: the biggest first.
  if (graph.cycles.length) {
    add("cycles", 1, `${plural(graph.cycles.length, "cycle")} (runtime imports that loop)`);
    [...graph.cycles]
      .sort((a, b) => b.length - a.length || a[0]! - b[0]!)
      .slice(0, 5)
      .forEach((c, i) => {
        add("cycles", i < 2 ? 2 : 3, cycleText(c.map(path)));
      });
  }

  // Unresolved imports, by code.
  const codes = Object.entries(graph.diagnostics.totals)
    .filter(([c]) => c.startsWith("UNRESOLVED_"))
    .sort((a, b) => b[1]! - a[1]! || compare(a[0], b[0]));
  if (codes.length) add("issues", 2, codes.map(([c, n]) => `${c} ${num(n!)}`).join(", "));

  return fill(items, budget);
}

/** Greedy fill by (tier, section, order); then renders sections in their fixed order. */
function fill(items: Item[], budget: number): Overview {
  const sectionRank = new Map(SECTIONS.map(([s], i) => [s, i]));
  const candidates = [...items].sort(
    (a, b) =>
      a.tier - b.tier || sectionRank.get(a.section)! - sectionRank.get(b.section)! || a.order - b.order,
  );
  const header = new Map(SECTIONS);
  const chosen = new Set<Item>();
  const open = new Set<Section>();
  let used = 0;
  for (const item of candidates) {
    let cost = item.text.length + 1;
    const title = header.get(item.section);
    if (title && !open.has(item.section)) cost += title.length + 5; // "\n## " + title + "\n"
    if (used + cost > budget) continue;
    used += cost;
    chosen.add(item);
    open.add(item.section);
  }

  const lines: string[] = [];
  let omitted = 0;
  for (const [section, title] of SECTIONS) {
    const all = items.filter((i) => i.section === section);
    const kept = all.filter((i) => chosen.has(i));
    omitted += all.length - kept.length;
    if (kept.length === 0) continue;
    if (title) lines.push("", `## ${title}`);
    lines.push(...kept.map((i) => i.text));
    // A "… N more" note when it still fits.
    const rest = all.length - kept.length;
    const note = `… ${num(rest)} more`;
    if (rest > 0 && used + note.length + 1 <= budget) {
      lines.push(note);
      used += note.length + 1;
    }
  }
  const text = lines.join("\n");
  return { text, tokens: estimateTokens(text), omitted };
}

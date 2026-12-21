import {
  createIndex,
  EdgeFlags,
  FileFlags,
  hotspots,
  neighbors,
  type FileKind,
  type GraphIndex,
  type RepoGraph,
} from "@repomind/core/graph";
import {
  DEFAULT_HIDE,
  type DiffState,
  type HideOptions,
  type VisibleEdge,
  type VisibleGraph,
  type VisibleNode,
  type ViewState,
} from "./types";

/** Folders-first aggregation (05 §4.1): decides which folders, files, and packages are visible. */

const PALETTE_SIZE = 8;
const TOP_PACKAGES = 30;
const MAX_FOCUS_DEPTH = 5;

interface Entry {
  path: string;
  kind: FileKind;
  flags: number;
  /** Index into graph.files; undefined for removed files drawn in diff mode. */
  file: number | undefined;
  dir: Dir;
  diff: DiffState | undefined;
}

interface Dir {
  /** Deepest path of a merged single-child chain ("" for the root). */
  path: string;
  /** Every raw folder path merged into this box (`src`, `src/app`). */
  aliases: string[];
  label: string;
  parent: Dir | null;
  children: Dir[];
  entries: Entry[];
  /** Files in this folder and below. */
  total: number;
  depth: number;
  color: number;
  hasCycle: boolean;
}

interface RawDir {
  path: string;
  files: Entry[];
  children: Set<string>;
}

const dirname = (p: string): string => {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
};
const basename = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
const byPath = (a: { path: string }, b: { path: string }): number =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0;

function hiddenKind(kind: FileKind, hide: Required<HideOptions>): boolean {
  switch (kind) {
    case "test":
      return hide.tests;
    case "story":
      return hide.stories;
    case "config":
      return hide.config;
    case "types":
      return hide.types;
    case "generated":
      return hide.generated;
    case "asset":
      return hide.assets;
    default:
      return false;
  }
}

function buildTree(entries: Array<Omit<Entry, "dir">>): { root: Dir; all: Dir[]; placed: Entry[] } {
  const raw = new Map<string, RawDir>();
  const ensure = (p: string): RawDir => {
    let d = raw.get(p);
    if (d) return d;
    d = { path: p, files: [], children: new Set() };
    raw.set(p, d);
    if (p !== "") ensure(dirname(p)).children.add(p);
    return d;
  };
  ensure("");
  const placed: Entry[] = [];
  for (const e of entries) {
    const entry = e as Entry;
    ensure(dirname(e.path)).files.push(entry);
    placed.push(entry);
  }

  const all: Dir[] = [];
  const make = (rawPath: string, parent: Dir | null): Dir => {
    let r = raw.get(rawPath)!;
    const aliases = [r.path];
    // Merge folders that only hold one folder (05 §4.1 step 2). Never merge the root.
    if (parent)
      while (r.files.length === 0 && r.children.size === 1) {
        r = raw.get([...r.children][0]!)!;
        aliases.push(r.path);
      }
    const label = parent && parent.path ? r.path.slice(parent.path.length + 1) : r.path;
    const dir: Dir = {
      path: r.path,
      aliases,
      label,
      parent,
      children: [],
      entries: r.files.sort(byPath),
      total: 0,
      depth: parent ? parent.depth + 1 : 0,
      color: -1,
      hasCycle: false,
    };
    for (const e of dir.entries) e.dir = dir;
    all.push(dir);
    for (const child of [...r.children].sort()) dir.children.push(make(child, dir));
    dir.total = dir.entries.length + dir.children.reduce((sum, c) => sum + c.total, 0);
    return dir;
  };
  const root = make("", null);

  // Top-level folders get a palette slot by size; nested folders inherit it (02 §3.2).
  [...root.children]
    .sort((a, b) => b.total - a.total || byPath(a, b))
    .forEach((d, i) => {
      const paint = (x: Dir): void => {
        x.color = i % PALETTE_SIZE;
        x.children.forEach(paint);
      };
      paint(d);
    });
  return { root, all, placed };
}

/** Leaves visible with this expanded set: files plus collapsed folders. */
function countItems(dir: Dir, expanded: Set<Dir>): number {
  let n = dir.entries.length;
  for (const c of dir.children) n += expanded.has(c) ? countItems(c, expanded) : 1;
  return n;
}

/** Visible nodes below an expanded folder (or the root), including expanded containers. */
function countNodes(dir: Dir, expanded: Set<Dir>): number {
  let n = dir.entries.length;
  for (const c of dir.children) n += 1 + (expanded.has(c) ? countNodes(c, expanded) : 0);
  return n;
}

function initialExpanded(root: Dir, all: Dir[], limit: number): Set<Dir> {
  // 1. The deepest level whose item count fits the limit.
  const maxDepth = all.reduce((m, d) => Math.max(m, d.depth), 0);
  let best = new Set<Dir>();
  for (let level = 1; level <= maxDepth; level++) {
    const candidate = new Set(all.filter((d) => d.depth >= 1 && d.depth <= level));
    if (countItems(root, candidate) > limit) break;
    best = candidate;
  }
  // 2. Then expand single folders, biggest first, while the total still fits.
  let items = countItems(root, best);
  for (let changed = true; changed;) {
    changed = false;
    const collapsed: Dir[] = [];
    const walk = (d: Dir): void => {
      for (const c of d.children) {
        if (best.has(c)) walk(c);
        else collapsed.push(c);
      }
    };
    walk(root);
    collapsed.sort((a, b) => b.total - a.total || byPath(a, b));
    for (const d of collapsed) {
      const delta = d.entries.length + d.children.length - 1;
      if (items + delta <= limit) {
        best.add(d);
        items += delta;
        changed = true;
      }
    }
  }
  return best;
}

export interface AggregateOptions {
  /** Reuse an index the caller already built. */
  index?: GraphIndex;
}

export function aggregate(
  graph: RepoGraph,
  view: ViewState = {},
  options: AggregateOptions = {},
): VisibleGraph {
  const hide: Required<HideOptions> = { ...DEFAULT_HIDE, ...view.hide };
  const mode = view.mode ?? (view.focus ? "focus" : view.diff ? "diff" : "overview");
  const maxNodes = view.maxNodes ?? 600;
  const ix = options.index ?? createIndex(graph);
  const includeTypeOnly = !hide.typeOnlyEdges;

  // --- Diff states by path ----------------------------------------------------------------
  const diffOf = new Map<string, DiffState>();
  const diff = mode === "diff" ? view.diff : undefined;
  if (diff) {
    for (const p of diff.changedFiles ?? []) diffOf.set(p, "changed");
    for (const [from] of [...diff.edges.added, ...diff.edges.removed]) diffOf.set(from, "changed");
    for (const p of diff.files.removed) diffOf.set(p, "removed");
    for (const p of diff.files.added) diffOf.set(p, "added");
  }

  // --- Which files take part -----------------------------------------------------------------
  let eligible = graph.files.map((f) => !hiddenKind(f.kind, hide));
  let hiddenFiles = eligible.reduce((n, ok) => n + (ok ? 0 : 1), 0);
  const focusSeeds: number[] = [];
  if (mode === "focus" && view.focus !== undefined) {
    const focus = view.focus.replace(/\/+$/, "");
    const exact = ix.pathIndex.get(focus);
    if (exact !== undefined) focusSeeds.push(exact);
    else graph.files.forEach((f, i) => f.path.startsWith(`${focus}/`) && focusSeeds.push(i));
    const depth = Math.min(MAX_FOCUS_DEPTH, Math.max(1, view.depth ?? 1));
    const near = new Set(focusSeeds);
    for (const seed of focusSeeds)
      for (const direction of ["out", "in"] as const)
        for (const layer of neighbors(ix, seed, { direction, depth, includeTypeOnly }))
          for (const f of layer) near.add(f);
    eligible = eligible.map((ok, i) => ok && near.has(i));
    for (const seed of focusSeeds) eligible[seed] = true; // the focus itself is never filtered out
    hiddenFiles = 0;
  }

  const raw: Array<Omit<Entry, "dir">> = [];
  graph.files.forEach((f, i) => {
    if (eligible[i])
      raw.push({ path: f.path, kind: f.kind, flags: f.flags, file: i, diff: diffOf.get(f.path) });
  });
  if (diff) {
    const present = new Set(graph.files.map((f) => f.path));
    for (const p of diff.files.removed)
      if (!present.has(p)) raw.push({ path: p, kind: "source", flags: 0, file: undefined, diff: "removed" });
    raw.sort(byPath);
  }
  const { root, all, placed } = buildTree(raw);
  const entryByFile = new Map<number, Entry>();
  const entryByPath = new Map<string, Entry>();
  for (const e of placed) {
    if (e.file !== undefined) entryByFile.set(e.file, e);
    entryByPath.set(e.path, e);
  }

  // --- Cycles and hotspots -----------------------------------------------------------------------
  const sccOf = new Map<number, number>();
  graph.cycles.forEach((members, c) => members.forEach((f) => sccOf.set(f, c)));
  for (const e of placed)
    if (e.file !== undefined && sccOf.has(e.file))
      for (let d: Dir | null = e.dir; d && !d.hasCycle; d = d.parent) d.hasCycle = true;
  const hot = new Set(hotspots(ix, 10).map((h) => h.file));

  // --- Packages ---------------------------------------------------------------------------------
  const packageUsers = new Map<number, Set<number>>();
  if (!hide.packages)
    for (const [from, pkg] of graph.packageEdges) {
      if (!entryByFile.has(from)) continue;
      let users = packageUsers.get(pkg);
      if (!users) packageUsers.set(pkg, (users = new Set()));
      users.add(from);
    }
  const usedPackages = [...packageUsers.keys()].sort(
    (a, b) =>
      packageUsers.get(b)!.size - packageUsers.get(a)!.size ||
      (graph.packages[a]!.name < graph.packages[b]!.name ? -1 : 1),
  );
  const packagesShown = usedPackages.length > 0;
  const packagesExpanded = packagesShown && view.packagesExpanded === true;
  const topPackages = new Set(packagesExpanded ? usedPackages.slice(0, TOP_PACKAGES) : []);
  const morePackages = packagesExpanded ? Math.max(0, usedPackages.length - TOP_PACKAGES) : 0;
  const packageNodeCount = packagesShown ? 1 + topPackages.size + (morePackages > 0 ? 1 : 0) : 0;

  // --- Expanded set ------------------------------------------------------------------------------
  let expanded: Set<Dir>;
  if (mode === "focus") expanded = new Set(all.filter((d) => d !== root));
  else if (view.expanded === undefined)
    expanded = initialExpanded(root, all, Math.max(1, (view.initialItems ?? 60) - (packagesShown ? 1 : 0)));
  else {
    const wanted = new Set(view.expanded);
    expanded = new Set(all.filter((d) => d !== root && d.aliases.some((a) => wanted.has(a))));
  }
  // Only folders whose ancestors are all expanded matter.
  const isVisible = (d: Dir): boolean => {
    for (let p = d.parent; p && p !== root; p = p.parent) if (!expanded.has(p)) return false;
    return true;
  };
  expanded = new Set([...expanded].filter(isVisible));

  // --- Node cap (05 §4.1 step 6) -------------------------------------------------------------------
  const autoCollapsed: string[] = [];
  while (countNodes(root, expanded) + packageNodeCount > maxNodes && expanded.size > 0) {
    let pick: Dir | undefined;
    let pickCount = -1;
    for (const d of expanded) {
      const n = countNodes(d, expanded);
      if (n > pickCount || (n === pickCount && pick && byPath(d, pick) < 0)) {
        pick = d;
        pickCount = n;
      }
    }
    const collapsed = pick!;
    for (const d of [...expanded]) {
      for (let p: Dir | null = d; p; p = p.parent)
        if (p === collapsed) {
          expanded.delete(d);
          break;
        }
    }
    autoCollapsed.push(collapsed.path);
  }

  // --- Nodes ---------------------------------------------------------------------------------------
  const dirId = (d: Dir): string => `d:${d.path}`;
  const nodes: VisibleNode[] = [];
  const repOf = new Map<Dir, string | null>(); // visible collapsed ancestor-or-self, or null when files show
  const groupDiff = (d: Dir): DiffState | undefined => {
    let any = false;
    let allAdded = true;
    let allRemoved = true;
    const walk = (x: Dir): void => {
      for (const e of x.entries) {
        if (e.diff) any = true;
        if (e.diff !== "added") allAdded = false;
        if (e.diff !== "removed") allRemoved = false;
      }
      x.children.forEach(walk);
    };
    walk(d);
    if (!any) return undefined;
    return allAdded ? "added" : allRemoved ? "removed" : "changed";
  };
  const emitFiles = (d: Dir): void => {
    for (const e of d.entries) {
      const node: VisibleNode = {
        id: `f:${e.path}`,
        kind: "file",
        label: basename(e.path),
        path: e.path,
        expanded: false,
        count: 1,
        color: d.color,
        fileKind: e.kind,
        entry: (e.flags & FileFlags.ENTRY) !== 0,
        hotspot: e.file !== undefined && hot.has(e.file),
        barrel: (e.flags & FileFlags.BARREL) !== 0,
        cycle: e.file !== undefined && sccOf.has(e.file),
      };
      const sub = dirname(e.path);
      if (sub) node.sublabel = sub;
      if (d !== root) node.parent = dirId(d);
      if (e.file !== undefined) node.file = e.file;
      if (e.diff) node.diff = e.diff;
      nodes.push(node);
    }
  };
  const emitDir = (d: Dir, rep: string | null): void => {
    repOf.set(d, rep);
    if (d === root) {
      emitFiles(d);
      for (const c of d.children) emitDir(c, expanded.has(c) ? null : dirId(c));
      return;
    }
    if (rep !== null && rep !== dirId(d)) {
      for (const c of d.children) emitDir(c, rep);
      return;
    }
    const node: VisibleNode = {
      id: dirId(d),
      kind: "group",
      label: d.label,
      path: d.path,
      expanded: expanded.has(d),
      count: d.total,
      color: d.color,
      entry: false,
      hotspot: false,
      barrel: false,
      cycle: d.hasCycle,
    };
    if (d.parent && d.parent !== root) node.parent = dirId(d.parent);
    const state = groupDiff(d);
    if (state) node.diff = state;
    nodes.push(node);
    if (expanded.has(d)) {
      emitFiles(d);
      for (const c of d.children) emitDir(c, expanded.has(c) ? null : dirId(c));
    } else for (const c of d.children) emitDir(c, rep);
  };
  emitDir(root, null);

  if (packagesShown) {
    nodes.push({
      id: "p:*",
      kind: "packages",
      label: "Packages",
      path: "",
      expanded: packagesExpanded,
      count: usedPackages.length,
      color: -1,
      entry: false,
      hotspot: false,
      barrel: false,
      cycle: false,
    });
    for (const pkg of usedPackages) {
      if (!topPackages.has(pkg)) continue;
      const name = graph.packages[pkg]!.name;
      nodes.push({
        id: `p:${name}`,
        kind: "package",
        label: name,
        path: name,
        parent: "p:*",
        expanded: false,
        count: packageUsers.get(pkg)!.size,
        color: -1,
        entry: false,
        hotspot: false,
        barrel: false,
        cycle: false,
      });
    }
    if (morePackages > 0)
      nodes.push({
        id: "p:+more",
        kind: "more",
        label: `+${morePackages} more`,
        path: "",
        parent: "p:*",
        expanded: false,
        count: morePackages,
        color: -1,
        entry: false,
        hotspot: false,
        barrel: false,
        cycle: false,
      });
  }

  // --- Edges (05 §4.1 step 4) ---------------------------------------------------------------------
  const visibleOf = (e: Entry): string => repOf.get(e.dir) ?? `f:${e.path}`;
  const packageId = (pkg: number): string =>
    !packagesExpanded ? "p:*" : topPackages.has(pkg) ? `p:${graph.packages[pkg]!.name}` : "p:+more";

  interface Acc {
    edge: VisibleEdge;
    added: number;
    removed: number;
  }
  const merged = new Map<string, Acc>();
  const add = (
    from: string,
    to: string,
    flags: number,
    cycle: boolean,
    state?: "added" | "removed",
  ): void => {
    if (from === to) return;
    const id = `${from}>${to}`;
    let acc = merged.get(id);
    if (!acc) {
      acc = {
        edge: { id, from, to, count: 0, flags: 0, typeOnly: true, dynamicOnly: true, cycle: false },
        added: 0,
        removed: 0,
      };
      merged.set(id, acc);
    }
    const e = acc.edge;
    e.count++;
    e.flags |= flags;
    if (!(flags & EdgeFlags.TYPE_ONLY)) e.typeOnly = false;
    if (flags !== EdgeFlags.DYNAMIC) e.dynamicOnly = false;
    if (cycle) e.cycle = true;
    if (state === "added") acc.added++;
    if (state === "removed") acc.removed++;
  };

  const addedEdges = new Set(diff?.edges.added.map(([a, b]) => `${a}\0${b}`));
  for (const [from, to, flags] of graph.edges) {
    if (!includeTypeOnly && flags & EdgeFlags.TYPE_ONLY) continue;
    const a = entryByFile.get(from);
    const b = entryByFile.get(to);
    if (!a || !b) continue;
    const cycle = sccOf.has(from) && sccOf.get(from) === sccOf.get(to);
    add(
      visibleOf(a),
      visibleOf(b),
      flags,
      cycle,
      addedEdges.has(`${a.path}\0${b.path}`) ? "added" : undefined,
    );
  }
  if (diff)
    for (const [fromPath, toPath, flags] of diff.edges.removed) {
      if (!includeTypeOnly && flags & EdgeFlags.TYPE_ONLY) continue;
      const a = entryByPath.get(fromPath);
      const b = entryByPath.get(toPath);
      if (a && b) add(visibleOf(a), visibleOf(b), flags, false, "removed");
    }
  if (packagesShown)
    for (const [from, pkg, flags] of graph.packageEdges) {
      if (!includeTypeOnly && flags & EdgeFlags.TYPE_ONLY) continue;
      const a = entryByFile.get(from);
      if (a) add(visibleOf(a), packageId(pkg), flags, false);
    }

  const edges = [...merged.values()]
    .map(({ edge, added, removed }) => {
      if (diff) {
        if (added > 0) edge.hasAdded = true;
        if (added === edge.count) edge.diff = "added";
        else if (removed === edge.count) edge.diff = "removed";
      }
      return edge;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    nodes,
    edges,
    expanded: [...expanded].map((d) => d.path).sort(),
    autoCollapsed,
    hiddenFiles,
    morePackages,
  };
}

/** Number of leaf items (files, collapsed folders, packages) a view shows: what 05 §4.1 step 2 targets. */
export function visibleItemCount(visible: VisibleGraph): number {
  return visible.nodes.filter((n) => !n.expanded).length;
}

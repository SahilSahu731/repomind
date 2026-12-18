import type { FileKind, RepoGraph } from "@repomind/core/graph";
import {
  aggregate,
  FONT,
  layoutGraph,
  DEFAULT_HIDE,
  textWidth,
  truncateMiddle,
  type Direction,
  type ElkLike,
  type HideOptions,
  type Layout,
  type VisibleGraph,
} from "@repomind/layout";
import { escapeXml } from "./escape";
import { renderSvg } from "./svg";
import { DARK, LIGHT, SANS, type ThemeColors } from "./theme";

/**
 * README embeds (RM-0901, 02 §11): a folder-level picture that stays readable at README width.
 * A README image is scaled to a few hundred pixels, so a wide layout turns into 3 px text. This
 * tries both directions and less and less detail, and keeps the most detailed one with legible labels.
 */

export type EmbedTheme = "light" | "dark" | "auto";

export interface EmbedOptions {
  theme?: EmbedTheme;
  /** Image width in px (default 800). */
  width?: number;
  /** How many folder levels to show: 1 is only the top folders. Chosen for legibility when absent. */
  depth?: number;
  /** Show only what is inside this folder. */
  focus?: string;
  hide?: HideOptions;
  title?: string;
  footer?: string;
  elk?: ElkLike;
}

/** Most boxes in an embed (02 §11). */
export const EMBED_MAX_ITEMS = 40;
const DETAIL_STEPS = [EMBED_MAX_ITEMS, 32, 26, 21, 17, 13, 9];
/** Smallest acceptable size of a folder label once the image is scaled to its width. */
const MIN_LABEL_PX = 7.5;
const LABEL_PX = 14;
/** Folders with fewer files stay closed: opening them adds boxes, not understanding. */
const MIN_OPEN = 8;
/** Tallest acceptable image, as a share of its width. */
const MAX_ASPECT = 1.45;
const PADDING = 16;

/** A graph of the files `path` returns a name for, under those names. Cycles that lose a member are dropped. */
function mapGraph(graph: RepoGraph, path: (file: RepoGraph["files"][number]) => string | null): RepoGraph {
  const index = new Map<number, number>();
  const files: RepoGraph["files"] = [];
  graph.files.forEach((f, i) => {
    const name = path(f);
    if (name === null) return;
    index.set(i, files.length);
    files.push({ ...f, path: name });
  });
  const edges: RepoGraph["edges"] = [];
  for (const [from, to, flags] of graph.edges) {
    const a = index.get(from);
    const b = index.get(to);
    if (a !== undefined && b !== undefined) edges.push([a, b, flags]);
  }
  return {
    ...graph,
    files,
    edges,
    packageEdges: [],
    cycles: graph.cycles.filter((c) => c.every((f) => index.has(f))).map((c) => c.map((f) => index.get(f)!)),
    entryPoints: graph.entryPoints.filter((e) => index.has(e.file)).map((e) => ({ ...e, file: index.get(e.file)! })),
  };
}

/** The part of a graph inside `folder`, with paths relative to it; null when nothing is there. */
export function scopeGraph(graph: RepoGraph, folder: string): RepoGraph | null {
  const prefix = `${folder.replace(/^\/+|\/+$/g, "")}/`;
  const scoped = mapGraph(graph, (f) => (f.path.startsWith(prefix) ? f.path.slice(prefix.length) : null));
  return scoped.files.length > 0 ? scoped : null;
}

const HIDDEN_BY: Partial<Record<FileKind, keyof HideOptions>> = {
  test: "tests",
  story: "stories",
  config: "config",
  types: "types",
  generated: "generated",
  asset: "assets",
};

/** Box for the files that sit directly in a folder that also has subfolders. */
const LOOSE = "(files)";
const dirname = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf("/")));

/** Moves loose files into one box per folder, so the picture shows folders, not single files. */
function groupLooseFiles(graph: RepoGraph): RepoGraph {
  const withChildren = new Set<string>([""]);
  for (const f of graph.files) for (let d = dirname(f.path); d; d = dirname(d)) withChildren.add(dirname(d));
  return mapGraph(graph, (f) => {
    const dir = dirname(f.path);
    const name = f.path.slice(dir ? dir.length + 1 : 0);
    return withChildren.has(dir) ? `${dir ? `${dir}/` : ""}${LOOSE}/${name}` : f.path;
  });
}

/** Folders around the code rather than the code itself: closed unless `depth` asks for them. */
const SIDE = /^(?:examples?|samples?|demos?|sandbox(?:es)?|playgrounds?|docs?|documentation|website|www|bench(?:es|marks?)?|perf-measures|scripts?|tests?|__tests__|e2e|fixtures?|\.[^/]*)$/i;

/**
 * The folders to open, biggest first, so detail goes where most of the code is. Stops at the first
 * folder that would take the picture past `limit` boxes, rather than filling it up with small ones.
 */
function foldersToOpen(graph: RepoGraph, limit: number, depth = Number.POSITIVE_INFINITY): string[] {
  const total = new Map<string, number>();
  const children = new Map<string, Set<string>>();
  for (const f of graph.files)
    for (let d = dirname(f.path); d; d = dirname(d)) {
      total.set(d, (total.get(d) ?? 0) + 1);
      const parent = dirname(d);
      children.set(parent, (children.get(parent) ?? new Set()).add(d));
    }
  /** Below a folder that holds only one folder, the same box (05 §4.1 step 2). */
  const chainEnd = (d: string): string => {
    let end = d;
    for (let c = children.get(end); c?.size === 1; c = children.get(end)) end = [...c][0]!;
    return end;
  };
  let closed = [...(children.get("") ?? [])].map((d) => ({ path: chainEnd(d), level: 1 }));
  const open: string[] = [];
  let boxes = closed.length;
  for (;;) {
    const next = closed
      .filter((d) => d.level < depth && (Number.isFinite(depth) || (total.get(d.path)! >= MIN_OPEN && !d.path.split("/").some((part) => SIDE.test(part)))) && (children.get(d.path)?.size ?? 0) > 0)
      .sort((a, b) => total.get(b.path)! - total.get(a.path)! || (a.path < b.path ? -1 : 1))[0];
    if (!next) break;
    const inside = [...children.get(next.path)!];
    if (boxes + inside.length - 1 > limit) break;
    boxes += inside.length - 1;
    open.push(next.path);
    closed = [...closed.filter((d) => d !== next), ...inside.map((d) => ({ path: chainEnd(d), level: next.level + 1 }))];
  }
  return open;
}

/** Keeps the `max` best-connected boxes (folders first) when a view has more, e.g. a folder of 300 files. */
export function trimVisible(visible: VisibleGraph, max: number): { visible: VisibleGraph; dropped: number } {
  const leaves = visible.nodes.filter((n) => !n.expanded);
  if (leaves.length <= max) return { visible, dropped: 0 };
  const links = new Map<string, number>();
  for (const e of visible.edges) for (const id of [e.from, e.to]) links.set(id, (links.get(id) ?? 0) + e.count);
  const keep = new Set(
    [...leaves]
      .sort(
        (a, b) =>
          Number(b.kind === "group") - Number(a.kind === "group") ||
          (links.get(b.id) ?? 0) - (links.get(a.id) ?? 0) ||
          (a.id < b.id ? -1 : 1),
      )
      .slice(0, max)
      .map((n) => n.id),
  );
  // Open folders stay while they still hold something.
  const parentOf = new Map(visible.nodes.map((n) => [n.id, n.parent]));
  for (const id of [...keep]) for (let p = parentOf.get(id); p; p = parentOf.get(p)) keep.add(p);
  return {
    visible: {
      ...visible,
      nodes: visible.nodes.filter((n) => keep.has(n.id)),
      edges: visible.edges.filter((e) => keep.has(e.from) && keep.has(e.to)),
    },
    dropped: leaves.length - max,
  };
}

interface Candidate {
  layout: Layout;
  labelPx: number;
  aspect: number;
  dropped: number;
}

/** The embed, or null when `focus` names a folder that isn't in the graph. */
export async function renderEmbedSvg(graph: RepoGraph, options: EmbedOptions = {}): Promise<string | null> {
  const width = options.width ?? 800;
  const scoped = options.focus ? scopeGraph(graph, options.focus) : graph;
  if (!scoped) return null;
  const hide: HideOptions = { ...DEFAULT_HIDE, ...options.hide };
  const shown = mapGraph(scoped, (f) => {
    const by = HIDDEN_BY[f.kind];
    return by && hide[by] ? null : f.path;
  });
  const folders = groupLooseFiles(shown);
  const base = { hide: { tests: false, stories: false, config: false, packages: true, typeOnlyEdges: hide.typeOnlyEdges ?? false } };

  const layOut = async (visible: VisibleGraph, direction: Direction, dropped: number): Promise<Candidate> => {
    const layout = await layoutGraph(visible, { direction, ...(options.elk ? { elk: options.elk } : {}) });
    const w = Math.max(width, layout.width + PADDING * 2);
    return { layout, dropped, labelPx: (LABEL_PX * width) / w, aspect: (layout.height + PADDING * 2) / w };
  };
  const fits = (c: Candidate) => c.labelPx >= MIN_LABEL_PX && c.aspect <= MAX_ASPECT;
  /** Legibility with a penalty for very tall images, to compare candidates when none fits. */
  const score = (c: Candidate) => c.labelPx / Math.max(1, c.aspect / MAX_ASPECT);

  const views: Array<() => VisibleGraph> = options.depth
    ? [() => aggregate(folders, { ...base, expanded: foldersToOpen(folders, EMBED_MAX_ITEMS, options.depth) })]
    : [
        // A small project: its files say more than its folders.
        ...(shown.files.length <= EMBED_MAX_ITEMS ? [() => aggregate(shown, { ...base, initialItems: EMBED_MAX_ITEMS })] : []),
        ...DETAIL_STEPS.map((limit) => () => aggregate(folders, { ...base, expanded: foldersToOpen(folders, limit) })),
      ];
  let best: Candidate | undefined;
  let last = "";
  for (const view of views) {
    const full = view();
    const key = full.nodes.map((n) => n.id).join("\n");
    if (key === last) continue; // Less detail wasn't possible: the same picture again.
    last = key;
    const { visible, dropped } = trimVisible(full, EMBED_MAX_ITEMS);
    const pair = [await layOut(visible, "RIGHT", dropped), await layOut(visible, "DOWN", dropped)];
    const fitting = pair.filter(fits);
    if (fitting.length > 0) {
      best = fitting.reduce((a, b) => (score(b) > score(a) ? b : a));
      break;
    }
    for (const c of pair) if (!best || score(c) > score(best)) best = c;
  }
  if (!best || best.layout.nodes.length === 0)
    return renderMessageSvg({ theme: options.theme, width, title: "Nothing to draw", message: "Every file here is hidden by the options." });

  const footer = [options.footer, best.dropped > 0 ? `${best.dropped} more not shown` : ""].filter(Boolean).join(" · ");
  return renderSvg(best.layout, {
    theme: options.theme ?? "auto",
    width,
    minWidth: width,
    padding: PADDING,
    title: options.title ?? "Architecture map",
    ...(footer ? { footer } : {}),
  });
}

export interface MessageOptions {
  theme?: EmbedTheme | undefined;
  width?: number;
  title: string;
  message?: string;
}

/** A short notice in place of a map: being made, not available, or a wrong option. */
export function renderMessageSvg({ theme = "auto", width = 800, title, message }: MessageOptions): string {
  const height = 160;
  const css = (c: ThemeColors) =>
    `.bg{fill:${c.canvas};stroke:${c.border}}.t{fill:${c.text};font-family:${SANS};font-size:16px;font-weight:600}.m{fill:${c.muted};font-family:${SANS};font-size:13px}`;
  const style = theme === "dark" ? css(DARK) : theme === "light" ? css(LIGHT) : `${css(LIGHT)}@media (prefers-color-scheme:dark){${css(DARK)}}`;
  const room = width - 48;
  const fit = (s: string, font: { size: number; weight: number }) => (textWidth(s, { ...FONT.label, ...font }) > room ? truncateMiddle(s, room, { ...FONT.label, ...font }) : s);
  const line = (y: number, cls: string, text: string) => `<text x="${width / 2}" y="${y}" class="${cls}" text-anchor="middle">${escapeXml(text)}</text>`;
  const t = fit(title, { size: 16, weight: 600 });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(message ? `${title}. ${message}` : title)}">` +
    `<title>${escapeXml(title)}</title><style>${style}</style>` +
    `<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="12" class="bg"/>` +
    line(message ? 76 : 86, "t", t) +
    (message ? line(102, "m", fit(message, { size: 13, weight: 400 })) : "") +
    `</svg>`
  );
}

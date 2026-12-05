import type { HideOptions } from "@repomind/layout";

/** Viewer URL-state params (05 §10.4). */
export const VIEWER_PARAMS = ["focus", "depth", "expand", "sel", "path", "hide", "view", "dir"] as const;
export type ViewerParam = (typeof VIEWER_PARAMS)[number];

export const VIEWS = ["map", "outline", "cycles", "hotspots", "entries", "path"] as const;
export type ViewName = (typeof VIEWS)[number];

export const FILTERS = ["tests", "stories", "config", "types", "packages"] as const;
export type FilterName = (typeof FILTERS)[number];

export interface ViewerState {
  /** Expanded folder paths; null means "the initial view" (aggregation picks). */
  expand: string[] | null;
  focus: string | null;
  depth: 1 | 2 | 3;
  sel: string | null;
  path: { from: string; to: string | null } | null;
  hide: Record<FilterName, boolean>;
  view: ViewName;
  dir: "right" | "down";
}

/** Same defaults as the layout's DEFAULT_HIDE (02 §9.1); kept literal so this module stays tiny. */
export const DEFAULT_FILTERS: Record<FilterName, boolean> = {
  tests: true,
  stories: true,
  config: true,
  types: false,
  packages: false,
};

export const initialState = (): ViewerState => ({
  expand: null,
  focus: null,
  depth: 1,
  sel: null,
  path: null,
  hide: { ...DEFAULT_FILTERS },
  view: "map",
  dir: "right",
});

/** Keeps only the params the viewer understands; unknown params are ignored (05 §10.4). */
export function pickViewerParams(search: URLSearchParams): Partial<Record<ViewerParam, string>> {
  const out: Partial<Record<ViewerParam, string>> = {};
  for (const key of VIEWER_PARAMS) {
    const value = search.get(key);
    if (value !== null) out[key] = value;
  }
  return out;
}

const list = (v: string | undefined): string[] =>
  v === undefined ? [] : v.split(",").map((s) => s.trim()).filter(Boolean);

/** Parses URL params into state. Paths are not checked here; see `dropUnknownPaths`. */
export function stateFromParams(search: URLSearchParams): ViewerState {
  const p = pickViewerParams(search);
  const s = initialState();
  if (p.expand !== undefined) s.expand = list(p.expand);
  if (p.focus) s.focus = p.focus;
  const depth = Number(p.depth);
  if (depth === 1 || depth === 2 || depth === 3) s.depth = depth;
  if (p.sel) s.sel = p.sel;
  if (p.path) {
    const [from, to] = p.path.split("..");
    if (from) s.path = { from, to: to || null };
  }
  if (p.hide !== undefined) {
    const hidden = new Set(list(p.hide));
    for (const f of FILTERS) s.hide[f] = hidden.has(f);
  }
  if (p.view && (VIEWS as readonly string[]).includes(p.view)) s.view = p.view as ViewName;
  if (p.dir === "down") s.dir = "down";
  return s;
}

/** Serializes state to params, leaving out defaults so links stay short. */
export function stateToParams(s: ViewerState): URLSearchParams {
  const out = new URLSearchParams();
  if (s.focus) out.set("focus", s.focus);
  if (s.focus && s.depth !== 1) out.set("depth", String(s.depth));
  if (s.expand !== null) out.set("expand", s.expand.join(","));
  if (s.sel) out.set("sel", s.sel);
  if (s.path) out.set("path", s.path.to ? `${s.path.from}..${s.path.to}` : s.path.from);
  const hidden = FILTERS.filter((f) => s.hide[f]);
  const defaults = FILTERS.filter((f) => DEFAULT_FILTERS[f]);
  if (hidden.join(",") !== defaults.join(",")) out.set("hide", hidden.join(","));
  if (s.view !== "map") out.set("view", s.view);
  if (s.dir !== "right") out.set("dir", s.dir);
  return out;
}

/**
 * Drops paths that are not in the graph (05 §10.4). Returns the cleaned state and whether
 * anything was dropped, so the host can show "That file isn't in this commit".
 */
export function dropUnknownPaths(
  s: ViewerState,
  hasFile: (path: string) => boolean,
  hasDir: (path: string) => boolean,
): { state: ViewerState; dropped: boolean } {
  let dropped = false;
  const keep = (p: string | null, ok: (p: string) => boolean): string | null => {
    if (p === null || ok(p)) return p;
    dropped = true;
    return null;
  };
  const anyPath = (p: string) => hasFile(p) || hasDir(p);
  const next: ViewerState = { ...s };
  next.focus = keep(s.focus, anyPath);
  next.sel = keep(s.sel, anyPath);
  if (s.expand) {
    next.expand = s.expand.filter((d) => {
      if (hasDir(d)) return true;
      dropped = true;
      return false;
    });
  }
  if (s.path) {
    const from = keep(s.path.from, hasFile);
    const to = keep(s.path.to, hasFile);
    next.path = from ? { from, to } : null;
  }
  return { state: next, dropped };
}

/** Maps viewer filters to the layout's hide options. */
export function hideOptions(s: ViewerState): HideOptions {
  return {
    tests: s.hide.tests,
    stories: s.hide.stories,
    config: s.hide.config,
    types: s.hide.types,
    packages: s.hide.packages,
    typeOnlyEdges: s.hide.types,
  };
}

export type ViewerAction =
  | { type: "replace"; state: ViewerState }
  | { type: "toggleFolder"; path: string; current: string[] }
  | { type: "setExpand"; expand: string[] | null }
  | { type: "focus"; path: string | null }
  | { type: "depth"; depth: 1 | 2 | 3 }
  | { type: "select"; path: string | null }
  | { type: "pathFrom"; path: string }
  | { type: "pathTo"; path: string }
  | { type: "clearPath" }
  | { type: "toggleFilter"; filter: FilterName }
  | { type: "view"; view: ViewName }
  | { type: "dir"; dir: "right" | "down" }
  | { type: "reset" };

/** Pure reducer for every viewer interaction (RM-0607 state transitions). */
export function reduce(s: ViewerState, a: ViewerAction): ViewerState {
  switch (a.type) {
    case "replace":
      return a.state;
    case "toggleFolder": {
      const open = new Set(a.current);
      if (open.has(a.path)) {
        for (const p of [...open]) if (p === a.path || p.startsWith(`${a.path}/`)) open.delete(p);
      } else open.add(a.path);
      return { ...s, expand: [...open].sort() };
    }
    case "setExpand":
      return { ...s, expand: a.expand };
    case "focus":
      return { ...s, focus: a.path, sel: a.path ?? s.sel };
    case "depth":
      return { ...s, depth: a.depth };
    case "select":
      return { ...s, sel: a.path };
    case "pathFrom":
      return { ...s, path: { from: a.path, to: s.path?.to ?? null }, view: "path" };
    case "pathTo":
      return s.path ? { ...s, path: { ...s.path, to: a.path }, view: "path" } : { ...s, path: { from: a.path, to: null }, view: "path" };
    case "clearPath":
      return { ...s, path: null, view: s.view === "path" ? "map" : s.view };
    case "toggleFilter":
      return { ...s, hide: { ...s.hide, [a.filter]: !s.hide[a.filter] } };
    case "view":
      return { ...s, view: a.view };
    case "dir":
      return { ...s, dir: a.dir };
    case "reset":
      return initialState();
  }
}

"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { RepoGraph } from "@repomind/core/graph";
import { aggregate, createWorkerElk, layoutGraph, patchLayout, type Layout, type LayoutDiff, type PositionedNode, type VisibleGraph } from "@repomind/layout";
import { exportJson, renderMermaid, renderSvg } from "@repomind/render";
import { Button, DropdownMenu, Kbd, Tabs } from "@repomind/ui";
import { Canvas, type CanvasDecor, type CanvasHandle, type Highlight } from "./Canvas";
import { Details } from "./Details";
import type { HostAdapter } from "./host";
import type { RepoRef } from "./links";
import { ancestors, buildModel, findPath, visibleIdFor, type GraphModel } from "./model";
import { Outline } from "./Outline";
import { Palette, type PaletteCommand } from "./Palette";
import {
  dropUnknownPaths,
  FILTERS,
  hideOptions,
  initialState,
  reduce,
  stateToParams,
  type FilterName,
  type ViewerAction,
  type ViewerState,
  type ViewName,
} from "./state";

export interface ViewerProps {
  graph: RepoGraph;
  repo?: RepoRef | null;
  host?: HostAdapter;
  initial?: ViewerState;
  /** Called after every change; `push` for focus changes (history entries), `replace` otherwise. */
  onStateChange?: (state: ViewerState, mode: "push" | "replace") => void;
  /** Bump to apply `initial` again (browser back and forward). */
  restoreKey?: number;
  /** The view chosen outside the viewer (a page-level tab bar). Applied when it changes. */
  view?: ViewName;
  /** Called whenever the viewer's view changes, including from the command palette. */
  onViewChange?: (view: ViewName) => void;
  /** Hide the built-in view tabs when the host page renders its own. */
  hideViewTabs?: boolean;
  /**
   * Live map (RM-1811). The graph is expected to change often: boxes keep their positions, new
   * ones are placed beside their neighbours without a full relayout, recently touched files glow,
   * and flagged files carry a badge.
   */
  live?: LiveOverlay;
  /** Draw `graph` as the head of this diff (added, removed and changed files and imports). */
  compare?: LayoutDiff | null;
  /**
   * Show this file on the map: open its folders, select it, and center it. A new `key` repeats it.
   * A file removed in `compare` (drawn, but not in `graph`) is centered without being selected.
   */
  reveal?: { path: string; key: number } | null;
}

export interface LiveOverlay {
  /** File path → when an agent last touched it (ms since epoch). */
  touched: ReadonlyMap<string, number>;
  /** When `touched` was read (ms since epoch): glows start this far into their fade. */
  now: number;
  /** File path → the open health flags on it, as one line each. */
  flags: ReadonlyMap<string, readonly string[]>;
  /** "Fix this": copy the instruction for the flags on a file. Hidden when absent. */
  onFix?: (path: string) => void;
}

const FILTER_LABELS: Record<FilterName, string> = {
  tests: "Tests",
  stories: "Stories",
  config: "Config files",
  types: "Type-only imports",
  packages: "Packages",
};

const VIEW_TABS: ReadonlyArray<{ id: ViewName; label: string }> = [
  { id: "map", label: "Map" },
  { id: "outline", label: "Outline" },
  { id: "cycles", label: "Cycles" },
  { id: "hotspots", label: "Hotspots" },
  { id: "entries", label: "Entry points" },
  { id: "path", label: "Path" },
];

function download(name: string, body: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function svgToPng(svg: string, width: number, height: number): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("render failed"));
      img.src = url;
    });
    const scale = Math.min(2, 8000 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function SideList({ title, items, empty }: { title: string; items: Array<{ key: string; label: string; meta?: string; onClick: () => void; active?: boolean }>; empty: string }) {
  return (
    <nav className="rmv-side" aria-label={title}>
      <h2>{title}</h2>
      {items.length === 0 ? (
        <p className="rmv-muted">{empty}</p>
      ) : (
        <ol>
          {items.map((it) => (
            <li key={it.key}>
              <button type="button" className={`rmv-sitem${it.active ? " rmv-sactive" : ""}`} aria-current={it.active || undefined} onClick={it.onClick}>
                <span className="rmv-mono">{it.label}</span>
                {it.meta && <span className="rmv-muted">{it.meta}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}

function PathPicker({ model, state, dispatch, path }: { model: GraphModel; state: ViewerState; dispatch: (a: ViewerAction) => void; path: number[] }) {
  const [draft, setDraft] = useState({ from: state.path?.from ?? "", to: state.path?.to ?? "" });
  const listId = "rmv-path-files";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (model.fileIndex.has(draft.from)) dispatch({ type: "pathFrom", path: draft.from });
    if (model.fileIndex.has(draft.to)) dispatch({ type: "pathTo", path: draft.to });
  };
  const complete = state.path?.from && state.path.to;
  return (
    <nav className="rmv-side" aria-label="Path finder">
      <h2>Find a path</h2>
      <form onSubmit={submit} className="rmv-pathform">
        <label>
          From
          <input className="rm-input" list={listId} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} placeholder="src/app/page.tsx" />
        </label>
        <label>
          To
          <input className="rm-input" list={listId} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} placeholder="src/lib/db.ts" />
        </label>
        <datalist id={listId}>
          {model.paths.slice(0, 2000).map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <div className="rmv-drow">
          <Button size="sm" type="submit" variant="primary">
            Find path
          </Button>
          {state.path && (
            <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "clearPath" })}>
              Clear
            </Button>
          )}
        </div>
      </form>
      {complete && path.length === 0 && (
        <p role="status" className="rmv-warn">
          No import path from {state.path!.from} to {state.path!.to!}.
        </p>
      )}
      {path.length > 0 && (
        <ol role="status" aria-label={`Path with ${path.length - 1} steps`}>
          {path.map((f, i) => (
            <li key={f} className="rmv-mono">
              {i}. {model.paths[f]}
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}

const NO_HOST: HostAdapter = {};

/** A 16 px line icon for the map controls. */
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Boxes in the first view of a repository (the layout's own default is 60). */
const INITIAL_ITEMS = 24;

export function Viewer({ graph, repo = null, host = NO_HOST, initial, onStateChange, restoreKey = 0, view, onViewChange, hideViewTabs = false, live, compare = null, reveal = null }: ViewerProps) {
  const model = useMemo(() => buildModel(graph), [graph]);
  const [state, rawDispatch] = useReducer(reduce, undefined, () => initial ?? initialState());
  const [layout, setLayout] = useState<Layout | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [cycleIx, setCycleIx] = useState<number | null>(null);
  const [legend, setLegend] = useState(false);
  const canvas = useRef<CanvasHandle>(null);
  const lastMode = useRef<"push" | "replace">("replace");
  const started = useRef(0);
  useEffect(() => {
    started.current = performance.now();
  }, []);
  const reported = useRef(false);

  const track = useCallback((event: string, props: Record<string, unknown> = {}) => host.analytics?.(event, props), [host]);
  const dispatch = useCallback(
    (a: ViewerAction) => {
      lastMode.current = a.type === "focus" ? "push" : "replace";
      if (a.type !== "replace") track("map_action", { action: a.type });
      rawDispatch(a);
    },
    [track],
  );

  // Drop unknown paths from incoming state (05 §10.4).
  const hasFile = useCallback((p: string) => model.fileIndex.has(p), [model]);
  const hasDir = useCallback((p: string) => p === "" || model.dirs.has(p), [model]);
  useEffect(() => {
    const { state: clean, dropped } = dropUnknownPaths(initial ?? initialState(), hasFile, hasDir);
    if (dropped) host.notify?.("That file isn't in this commit.");
    lastMode.current = "replace";
    rawDispatch({ type: "replace", state: clean });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, restoreKey]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    onStateChange?.(state, lastMode.current);
  }, [state, onStateChange]);

  // A page-level tab bar drives the view: apply it when it changes (not on mount, so the viewer's
  // own first choice, like the outline on phones, wins and is reported back below).
  const lastViewProp = useRef(view);
  useEffect(() => {
    if (view === undefined || view === lastViewProp.current) return;
    lastViewProp.current = view;
    if (view !== state.view) dispatch({ type: "view", view });
  }, [view, state.view, dispatch]);
  useEffect(() => {
    onViewChange?.(state.view);
  }, [state.view, onViewChange]);

  const hide = useMemo(() => hideOptions(state), [state]);
  // Live: the first view's folders stay open as the graph changes, so an added file doesn't
  // reshuffle which folders the initial view picks.
  const [pinned, setPinned] = useState<string[] | null>(null);
  const isLive = live !== undefined;
  const visible: VisibleGraph = useMemo(() => {
    const focus = state.focus ?? undefined;
    const expand = state.expand ?? (isLive ? pinned : null);
    const v = aggregate(
      graph,
      {
        ...(expand ? { expanded: expand } : {}),
        ...(compare ? { mode: "diff" as const, diff: compare } : {}),
        ...(focus ? { focus, depth: state.depth, mode: "focus" as const } : {}),
        hide,
        packagesExpanded: false,
        // Start mostly folded: ~24 boxes read at a glance; folders open on click.
        initialItems: INITIAL_ITEMS,
      },
      { index: model.index },
    );
    return v;
  }, [graph, model, state.expand, state.focus, state.depth, hide, isLive, compare, pinned]);
  // Adjusting state during render (not in an effect): React re-renders before painting.
  if (isLive && !state.expand && pinned === null) setPinned(visible.expanded);

  const elk = useMemo(() => (host.elkWorker ? createWorkerElk(host.elkWorker) : undefined), [host]);
  const lastLayout = useRef<Layout | null>(null);
  useEffect(() => {
    lastLayout.current = layout;
  }, [layout]);
  useEffect(() => {
    let live = true;
    const direction = state.dir === "down" ? "DOWN" : "RIGHT";
    // Live: patch the previous layout when the change allows it (no ELK, nothing moves).
    const prev = lastLayout.current;
    if (isLive && prev && prev.direction === direction) {
      const patched = patchLayout(prev, visible);
      if (patched) {
        lastLayout.current = patched;
        setLayout(patched);
        return;
      }
    }
    layoutGraph(visible, { direction, ...(elk ? { elk } : {}) })
      .then((l) => {
        if (!live) return;
        setLayout(l);
        setLayoutError(null);
        if (!reported.current) {
          reported.current = true;
          track("map_viewed", { ms_to_map: Math.round(performance.now() - started.current), nodes: l.nodes.length });
        }
      })
      .catch((e: unknown) => live && setLayoutError((e as Error).message));
    return () => {
      live = false;
    };
  }, [visible, state.dir, elk, track, isLive]);

  const ids = useMemo(() => new Set(visible.nodes.map((n) => n.id)), [visible]);
  const toId = useCallback((p: string) => visibleIdFor(visible, ids, p), [visible, ids]);
  const pathFiles = useMemo(
    () => (state.path?.from && state.path.to ? findPath(model, state.path.from, state.path.to) : []),
    [model, state.path],
  );

  const highlight: Highlight = useMemo(() => {
    const h: Highlight = { selected: null, related: null, out: new Set(), in: new Set(), path: new Map(), pathNodes: new Set(), cycleNodes: new Set() };
    if (pathFiles.length > 0) {
      const chain: string[] = [];
      for (const f of pathFiles) {
        const id = toId(model.paths[f]!);
        if (id && chain[chain.length - 1] !== id) chain.push(id);
      }
      chain.forEach((id, i) => {
        h.pathNodes.add(id);
        if (i > 0) h.path.set(`${chain[i - 1]}>${id}`, i);
      });
      h.related = new Set(chain);
    }
    const cycle = state.view === "cycles" && cycleIx !== null ? graph.cycles[cycleIx] : undefined;
    if (cycle) {
      for (const f of cycle) {
        const id = toId(model.paths[f]!);
        if (id) h.cycleNodes.add(id);
      }
      h.related = new Set(h.cycleNodes);
    }
    if (state.sel) {
      const sel = toId(state.sel);
      if (sel) {
        h.selected = sel;
        if (!h.related) {
          h.related = new Set([sel]);
          for (const e of visible.edges) {
            if (e.from === sel) {
              h.out.add(e.to);
              h.related.add(e.to);
            } else if (e.to === sel) {
              h.in.add(e.from);
              h.related.add(e.from);
            }
          }
        }
      }
    }
    return h;
  }, [pathFiles, toId, model, state.view, state.sel, cycleIx, graph.cycles, visible.edges]);

  const decor: CanvasDecor | undefined = useMemo(() => {
    if (!live) return undefined;
    const touched = new Map<string, number>();
    for (const [p, at] of live.touched) {
      const id = toId(p);
      if (id) touched.set(id, Math.max(at, touched.get(id) ?? 0));
    }
    const flags = new Map<string, number>();
    for (const [p, list] of live.flags) {
      const id = toId(p);
      if (id && list.length) flags.set(id, (flags.get(id) ?? 0) + list.length);
    }
    return { touched, flags, now: live.now };
  }, [live, toId]);
  const selFlags = state.sel && live ? live.flags.get(state.sel) : undefined;

  const expandTo = useCallback(
    (path: string) => {
      const current = new Set(state.expand ?? visible.expanded);
      for (const d of ancestors(path)) current.add(d);
      if (model.dirs.has(path)) current.add(path);
      dispatch({ type: "setExpand", expand: [...current].sort() });
    },
    [state.expand, visible.expanded, model, dispatch],
  );

  const selectFile = useCallback(
    (path: string) => {
      expandTo(path);
      dispatch({ type: "select", path });
      if (state.view === "outline") return;
      requestAnimationFrame(() => canvas.current?.centerOn(`f:${path}`));
    },
    [expandTo, dispatch, state.view],
  );

  const revealed = useRef(0);
  useEffect(() => {
    if (!reveal || reveal.key === revealed.current) return;
    revealed.current = reveal.key;
    if (state.view !== "map") dispatch({ type: "view", view: "map" });
    if (model.fileIndex.has(reveal.path)) selectFile(reveal.path);
    else {
      expandTo(reveal.path);
      // The removed file's box appears with the next layout.
      setTimeout(() => canvas.current?.centerOn(`f:${reveal.path}`), 300);
    }
  }, [reveal, state.view, model, selectFile, expandTo, dispatch]);

  const onActivate = useCallback(
    (n: PositionedNode, how: "click" | "double" | "space" | "enter") => {
      if (n.kind === "group") {
        if (how === "click" || how === "space" || how === "enter") dispatch({ type: "toggleFolder", path: n.path, current: state.expand ?? visible.expanded });
        if (how === "click") dispatch({ type: "select", path: n.path });
        return;
      }
      if (n.kind === "file") {
        if (how === "double" || how === "enter") dispatch({ type: "focus", path: n.path });
        else dispatch({ type: "select", path: n.path });
      }
    },
    [dispatch, state.expand, visible.expanded],
  );

  // Keyboard: ⌘K / Ctrl+K opens the palette; Escape exits focus, then clears selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (e.key !== "Escape" || palette) return;
      const target = e.target as HTMLElement;
      if (target.closest("[role=dialog], input, textarea")) return;
      if (state.focus) dispatch({ type: "focus", path: null });
      else if (state.sel) dispatch({ type: "select", path: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, state.focus, state.sel, dispatch]);

  const isHidden = useCallback(
    (i: number) => {
      const k = graph.files[i]!.kind;
      return (k === "test" && state.hide.tests) || (k === "story" && state.hide.stories) || (k === "config" && state.hide.config) || (k === "types" && state.hide.types);
    },
    [graph, state.hide],
  );

  const share = (kind: "link" | "permalink") => {
    const search = stateToParams(state).toString();
    const links = host.shareLinks?.(search);
    const url = links ? links[kind] : `${location.origin}${location.pathname}${search ? `?${search}` : ""}`;
    void navigator.clipboard?.writeText(url).then(() => host.notify?.(kind === "link" ? "Link copied" : "Permalink copied"));
    track("share_link_copied", { kind });
  };
  const exportAs = async (format: "svg" | "png" | "mermaid" | "json") => {
    const base = repo ? `${repo.owner}-${repo.repo}-${repo.sha.slice(0, 7)}` : "repomind-map";
    const title = repo ? `${repo.owner}/${repo.repo}` : "Architecture map";
    track("export_downloaded", { format });
    if (format === "json") return download(`${base}.json`, exportJson(graph), "application/json");
    if (format === "mermaid") return download(`${base}.mmd`, renderMermaid(visible).text, "text/plain");
    if (!layout) return;
    const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    const svg = renderSvg(layout, { theme, title, footer: [host.siteName ?? "RepoMind", repo?.sha.slice(0, 7)].filter(Boolean).join(" · ") });
    if (format === "svg") return download(`${base}.svg`, svg, "image/svg+xml");
    try {
      download(`${base}.png`, await svgToPng(svg, layout.width + 32, layout.height + 60), "image/png");
    } catch {
      host.notify?.("Couldn't render the PNG. Try SVG instead.");
    }
  };

  const setView = (view: ViewName) => dispatch({ type: "view", view });
  const commands: PaletteCommand[] = [
    ...FILTERS.map((f) => ({ id: `filter-${f}`, label: `${state.hide[f] ? "Show" : "Hide"} ${FILTER_LABELS[f].toLowerCase()}`, run: () => dispatch({ type: "toggleFilter", filter: f }) })),
    { id: "path", label: "Find path between files", run: () => setView("path") },
    { id: "cycles", label: "Show cycles", run: () => setView("cycles") },
    { id: "hotspots", label: "Show hotspots", run: () => setView("hotspots") },
    { id: "entries", label: "Show entry points", run: () => setView("entries") },
    { id: "outline", label: state.view === "outline" ? "Switch to map view" : "Switch to outline view", run: () => setView(state.view === "outline" ? "map" : "outline") },
    { id: "dir", label: "Toggle layout direction", run: () => dispatch({ type: "dir", dir: state.dir === "right" ? "down" : "right" }) },
    {
      id: "theme",
      label: "Switch theme",
      run: () => {
        const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        document.cookie = `rm-theme=${next}; path=/; max-age=31536000; samesite=lax`;
      },
    },
    { id: "copy", label: "Copy link", run: () => share("link") },
    { id: "fit", label: "Fit to screen", run: () => canvas.current?.fit() },
  ];

  const crumbs = state.focus ?? state.sel;
  const side = (() => {
    switch (state.view) {
      case "cycles":
        return (
          <SideList
            title={`Cycles (${graph.cycles.length})`}
            empty="No dependency cycles. Nice."
            items={graph.cycles
              .map((c, i) => ({ c, i }))
              .sort((a, b) => b.c.length - a.c.length || a.i - b.i)
              .map(({ c, i }) => ({
                key: String(i),
                label: `${c.length} files: ${c.slice(0, 3).map((f) => model.paths[f]!.split("/").pop()).join(", ")}${c.length > 3 ? "…" : ""}`,
                active: cycleIx === i,
                onClick: () => {
                  setCycleIx(i);
                  for (const f of c) expandTo(model.paths[f]!);
                },
              }))}
          />
        );
      case "hotspots":
        return (
          <SideList
            title="Hotspots"
            empty="No hotspots."
            items={model.hot.map((h) => ({ key: String(h.file), label: model.paths[h.file]!, meta: `${h.fanIn} importers`, active: state.sel === model.paths[h.file], onClick: () => selectFile(model.paths[h.file]!) }))}
          />
        );
      case "entries":
        return (
          <SideList
            title={`Entry points (${graph.entryPoints.length})`}
            empty="No entry points found."
            items={graph.entryPoints.slice(0, 200).map((e) => ({ key: String(e.file), label: model.paths[e.file]!, meta: e.reasons.join(", "), active: state.sel === model.paths[e.file], onClick: () => selectFile(model.paths[e.file]!) }))}
          />
        );
      case "path":
        return <PathPicker key={`${state.path?.from ?? ""}|${state.path?.to ?? ""}`} model={model} state={state} dispatch={dispatch} path={pathFiles} />;
      default:
        return null;
    }
  })();

  return (
    <div className={`rmv-root rmv-view-${state.view}${state.sel ? " rmv-has-details" : ""}`}>
      <div className={`rmv-toolbar${hideViewTabs ? " rmv-toolbar-bare" : ""}`}>
        {hideViewTabs ? (
          <button type="button" className="rmv-search" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K Meta+K">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <span>Search files and commands</span>
            <Kbd>⌘K</Kbd>
          </button>
        ) : (
          <Tabs label="View" value={state.view} onChange={setView} tabs={VIEW_TABS} />
        )}
        <div className="rmv-tools">
          {!hideViewTabs && (
            <Button size="sm" variant="ghost" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K Meta+K">
              Search <Kbd>⌘K</Kbd>
            </Button>
          )}
          <DropdownMenu
            label="Filters"
            trigger={`Filters${FILTERS.some((f) => state.hide[f]) ? ` (${FILTERS.filter((f) => state.hide[f]).length} hidden)` : ""}`}
            items={FILTERS.map((f) => ({ id: f, label: `${state.hide[f] ? "☐ Show" : "☑ Hide"} ${FILTER_LABELS[f].toLowerCase()}`, onSelect: () => dispatch({ type: "toggleFilter", filter: f }) }))}
          />
          <DropdownMenu
            label="Share"
            trigger="Share"
            items={[
              { id: "link", label: "Copy link", onSelect: () => share("link") },
              { id: "permalink", label: "Copy permalink", onSelect: () => share("permalink") },
              ...(host.openEmbedBuilder ? [{ id: "embed", label: "Add to your README", onSelect: () => host.openEmbedBuilder!() }] : []),
              { id: "svg", label: "Download SVG", onSelect: () => void exportAs("svg") },
              { id: "png", label: "Download PNG", onSelect: () => void exportAs("png") },
              { id: "mermaid", label: "Download Mermaid", onSelect: () => void exportAs("mermaid") },
              { id: "json", label: "Download JSON", onSelect: () => void exportAs("json") },
            ]}
          />
        </div>
      </div>

      {(crumbs || state.focus || visible.autoCollapsed.length > 0 || visible.hiddenFiles > 0) && (
        <div className="rmv-subbar">
          {crumbs && (
            <nav aria-label="Breadcrumbs" className="rmv-crumbs">
              <button type="button" className="rmv-link" onClick={() => dispatch({ type: "setExpand", expand: null })}>
                root
              </button>
              {[...ancestors(crumbs), crumbs].map((p) => (
                <span key={p}>
                  {" / "}
                  <button type="button" className="rmv-link" onClick={() => (model.dirs.has(p) ? expandTo(p) : selectFile(p))}>
                    {p.slice(p.lastIndexOf("/") + 1)}
                  </button>
                </span>
              ))}
            </nav>
          )}
          {state.focus && (
            <span className="rmv-focusbar">
              Focus: depth{" "}
              {([1, 2, 3] as const).map((d) => (
                <button key={d} type="button" className={`rmv-chipbtn${state.depth === d ? " rmv-on" : ""}`} aria-pressed={state.depth === d} onClick={() => dispatch({ type: "depth", depth: d })}>
                  {d}
                </button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "focus", path: null })}>
                Exit focus <Kbd>Esc</Kbd>
              </Button>
            </span>
          )}
          {visible.autoCollapsed.length > 0 && (
            <span className="rmv-muted" role="status">
              Collapsed {visible.autoCollapsed.length} big {visible.autoCollapsed.length === 1 ? "folder" : "folders"} to keep the map readable.
            </span>
          )}
          {visible.hiddenFiles > 0 && <span className="rmv-muted">{visible.hiddenFiles.toLocaleString("en-US")} {visible.hiddenFiles === 1 ? "file" : "files"} hidden by filters</span>}
        </div>
      )}

      <div className="rmv-body">
        {side}
        <div className="rmv-main">
          {state.view === "outline" ? (
            <Outline model={model} isHidden={isHidden} selected={state.sel} onSelect={(p) => dispatch({ type: "select", path: p })} />
          ) : layoutError ? (
            <p className="rmv-muted" role="alert">
              Couldn&apos;t lay out this map: {layoutError}
            </p>
          ) : !layout ? (
            <p className="rmv-muted" role="status">
              Laying out the map…
            </p>
          ) : (
            <>
              <Canvas layout={layout} highlight={highlight} onActivate={onActivate} onBackground={() => dispatch({ type: "select", path: null })} handle={canvas} label={repo ? `Dependency map of ${repo.owner}/${repo.repo}` : "Dependency map"} decor={decor} />
              <div className="rmv-controls" role="toolbar" aria-label="Map controls">
                <button type="button" onClick={() => canvas.current?.zoomBy(1.25)} aria-label="Zoom in" title="Zoom in">
                  <Icon d="M8 3.5v9M3.5 8h9" />
                </button>
                <button type="button" onClick={() => canvas.current?.zoomBy(0.8)} aria-label="Zoom out" title="Zoom out">
                  <Icon d="M3.5 8h9" />
                </button>
                <button type="button" onClick={() => canvas.current?.fit()} aria-label="Fit to screen" title="Fit to screen">
                  <Icon d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "dir", dir: state.dir === "right" ? "down" : "right" })}
                  aria-label={state.dir === "right" ? "Lay out top to bottom" : "Lay out left to right"}
                  title={state.dir === "right" ? "Lay out top to bottom" : "Lay out left to right"}
                >
                  {state.dir === "right" ? <Icon d="M8 3v10M4.5 9.5 8 13l3.5-3.5" /> : <Icon d="M3 8h10M9.5 4.5 13 8l-3.5 3.5" />}
                </button>
                <button type="button" onClick={() => dispatch({ type: "reset" })} aria-label="Reset view" title="Reset view">
                  <Icon d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 3v2.5H6" />
                </button>
              </div>
              <div className="rmv-legend">
                <button type="button" aria-expanded={legend} onClick={() => setLegend((v) => !v)}>
                  Legend
                </button>
                {legend && (
                  <ul>
                    <li>
                      <span className="rmv-lg rmv-lg-group" /> Folder (click to expand)
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-file" /> File
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-pkg" /> External package
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-edge" /> Import
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-dyn" /> Dynamic import
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-type" /> Type-only import
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-cyc" /> Cycle
                    </li>
                    <li>
                      <span className="rmv-lg rmv-lg-entry" /> Entry point · <span className="rmv-lg rmv-lg-hot" /> Hotspot
                    </li>
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
        {state.sel && (
          <Details
            key={state.sel}
            model={model}
            path={state.sel}
            repo={repo}
            host={host}
            onSelect={selectFile}
            onFocus={(p) => dispatch({ type: "focus", path: p })}
            onExpand={(p) => expandTo(p)}
            onPathFrom={(p) => dispatch({ type: "pathFrom", path: p })}
            onClose={() => dispatch({ type: "select", path: null })}
            flags={selFlags}
            onFix={live?.onFix && state.sel ? () => live.onFix!(state.sel!) : undefined}
          />
        )}
      </div>
      {palette && <Palette open onClose={() => setPalette(false)} paths={model.paths} commands={commands} onFile={selectFile} />}
    </div>
  );
}

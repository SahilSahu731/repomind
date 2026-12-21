"use client";

import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { Layout, PositionedBundle, PositionedEdge, PositionedNode } from "@repomind/layout";

/** The interactive map canvas (RM-0606): SVG with pan, zoom, fit, minimap, and zoom-based density. */

export interface Highlight {
  selected: string | null;
  /** Nodes to keep at full opacity; null means "everything". */
  related: Set<string> | null;
  out: Set<string>;
  in: Set<string>;
  /** Path edges with their step numbers. */
  path: Map<string, number>;
  pathNodes: Set<string>;
  cycleNodes: Set<string>;
}

export interface CanvasHandle {
  fit(): void;
  zoomBy(factor: number): void;
  centerOn(id: string): void;
}

interface Transform {
  x: number;
  y: number;
  k: number;
}

const MIN_K = 0.08;
const MAX_K = 2.5;
const PAD = 40;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const compact = (n: number): string =>
  n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n);

/** An orthogonal route as a path with rounded corners: easier to follow than hard right angles. */
export function roundedPath(points: ReadonlyArray<readonly [number, number]>, radius = 10): string {
  if (points.length < 2) return "";
  const [x0, y0] = points[0]!;
  let d = `M${x0} ${y0}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1]!;
    const [x, y] = points[i]!;
    const [nx, ny] = points[i + 1]!;
    const inLen = Math.hypot(x - px, y - py);
    const outLen = Math.hypot(nx - x, ny - y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 0.5) {
      d += `L${x} ${y}`;
      continue;
    }
    const ax = x - ((x - px) / inLen) * r;
    const ay = y - ((y - py) / inLen) * r;
    const bx = x + ((nx - x) / outLen) * r;
    const by = y + ((ny - y) / outLen) * r;
    d += `L${ax} ${ay}Q${x} ${y} ${bx} ${by}`;
  }
  const [xl, yl] = points[points.length - 1]!;
  return `${d}L${xl} ${yl}`;
}

function density(k: number): string {
  if (k < 0.2) return "rmv-z0";
  if (k < 0.35) return "rmv-z1";
  if (k < 0.6) return "rmv-z2";
  return "rmv-z3";
}

/** Live map overlays (RM-1811): keyed by visible box id. */
export interface CanvasDecor {
  /** When an agent last touched something in the box (ms since epoch). */
  touched: ReadonlyMap<string, number>;
  /** Open health flags in the box. */
  flags: ReadonlyMap<string, number>;
  /** When `touched` was read (ms since epoch). */
  now: number;
}

interface NodeProps {
  n: PositionedNode;
  state: string;
  animate: boolean;
  onActivate: (n: PositionedNode, how: "click" | "double" | "space" | "enter") => void;
  onHover: (id: string | null) => void;
  /** Live map: how long ago an agent touched this box (ms), keyed by when. */
  touchedAt?: number | undefined;
  touchedAge?: number | undefined;
  /** Live map: open health flags on this box. */
  flagCount?: number | undefined;
}

const NodeView = memo(function NodeView({ n, state, animate, onActivate, onHover, touchedAt, touchedAge = 0, flagCount = 0 }: NodeProps) {
  const tint = n.color >= 0 ? `var(--rm-group-${(n.color % 8) + 1})` : "var(--rm-border-strong)";
  const base =
    n.kind === "file" ? `${n.path}` : n.kind === "group" ? `Folder ${n.path || n.label}, ${n.count} files` : n.label;
  const label = flagCount > 0 ? `${base}, ${flagCount} health ${flagCount === 1 ? "flag" : "flags"}` : base;
  const extras = (
    <>
      {touchedAt !== undefined && (
        // Remounted on every touch (key), so the fade restarts; the delay skips the time already passed.
        <rect
          key={touchedAt}
          width={n.width}
          height={n.height}
          rx={n.expanded ? 14 : 10}
          className="rmv-glow"
          style={{ animationDelay: `${-Math.max(0, touchedAge / 1000)}s` }}
          aria-hidden="true"
        />
      )}
      {flagCount > 0 && (
        <g className="rmv-flag" transform={`translate(${n.width - 2} 2)`} aria-hidden="true">
          <circle r={9} />
          <text y={4} textAnchor="middle">
            {flagCount > 9 ? "9+" : flagCount}
          </text>
        </g>
      )}
    </>
  );
  const common = {
    className: `rmv-node rmv-${n.kind}${n.expanded ? " rmv-open" : ""}${n.cycle ? " rmv-cyc" : ""} ${state}`,
    style: { transform: `translate(${n.x}px, ${n.y}px)`, transition: animate ? undefined : "none" },
    "data-id": n.id,
    onMouseEnter: () => onHover(n.id),
    onMouseLeave: () => onHover(null),
  };
  const interactive = {
    tabIndex: 0,
    role: "button",
    "aria-label": label,
    "aria-expanded": n.kind === "group" ? n.expanded : undefined,
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      onActivate(n, e.detail >= 2 ? "double" : "click");
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        onActivate(n, "space");
      } else if (e.key === "Enter") {
        e.preventDefault();
        onActivate(n, "enter");
      }
    },
  };

  if (n.expanded) {
    return (
      <g {...common} {...interactive}>
        <rect width={n.width} height={n.height} rx={14} style={{ fill: tint, stroke: tint }} className="rmv-box" />
        <circle cx={18} cy={19} r={4} style={{ fill: tint }} className="rmv-dot" />
        <text x={30} y={23} className="rmv-t">
          {n.label}
        </text>
        <text x={n.width - 14} y={23} className="rmv-tm" textAnchor="end">
          {compact(n.count)} {n.count === 1 ? "file" : "files"}
        </text>
        {extras}
      </g>
    );
  }
  if (n.kind === "group" || n.kind === "packages") {
    const chip = compact(n.count);
    const chipW = Math.max(22, chip.length * 7 + 12);
    return (
      <g {...common} {...interactive}>
        <rect width={n.width} height={n.height} rx={12} className="rmv-box" style={n.kind === "group" ? { fill: tint, stroke: tint } : undefined} />
        {n.kind === "group" && <circle cx={16} cy={n.height / 2} r={4} style={{ fill: tint }} className="rmv-dot" />}
        <text x={n.kind === "group" ? 28 : 16} y={n.height / 2 + 5} className="rmv-t">
          {n.label}
        </text>
        <rect x={n.width - chipW - 12} y={n.height / 2 - 10} width={chipW} height={20} rx={10} className="rmv-chip" />
        <text x={n.width - 12 - chipW / 2} y={n.height / 2 + 4} className="rmv-tm" textAnchor="middle">
          {chip}
        </text>
        {extras}
      </g>
    );
  }
  if (n.kind === "file") {
    return (
      <g {...common} {...interactive}>
        <title>{n.path}</title>
        <rect width={n.width} height={n.height} rx={8} className="rmv-box" />
        <rect x={0} y={8} width={3} height={Math.max(4, n.height - 16)} rx={1.5} style={{ fill: tint }} className="rmv-stripe" />
        <text x={14} y={n.sublabel ? 19 : 27} className="rmv-tf">
          {n.label}
        </text>
        {n.sublabel && (
          <text x={14} y={34} className="rmv-tm rmv-sub">
            {n.sublabel}
          </text>
        )}
        {n.entry && <circle cx={0} cy={n.height / 2} r={4} className="rmv-entry" />}
        {n.hotspot && <circle cx={n.width - 8} cy={8} r={3} className="rmv-hot" />}
        {extras}
      </g>
    );
  }
  return (
    <g {...common} {...interactive}>
      <rect width={n.width} height={n.height} rx={n.height / 2} className="rmv-box" />
      <text x={n.width / 2} y={n.height / 2 + 4} className="rmv-tp" textAnchor="middle">
        {n.label}
      </text>
      {extras}
    </g>
  );
});

function edgeClass(e: PositionedEdge, h: Highlight, hover: string | null): string {
  const c = ["rmv-edge"];
  if (e.cycle) c.push("rmv-ecyc");
  if (e.typeOnly) c.push("rmv-etype");
  else if (e.dynamicOnly) c.push("rmv-edyn");
  if (h.path.has(e.id)) c.push("rmv-epath");
  else if (h.selected && e.from === h.selected) c.push("rmv-eout");
  else if (h.selected && e.to === h.selected) c.push("rmv-ein");
  else if (h.related) c.push("rmv-fade");
  if (hover && (e.from === hover || e.to === hover)) c.push("rmv-ehover");
  return c.join(" ");
}

export function Canvas({
  layout,
  highlight,
  onActivate,
  onBackground,
  handle,
  label,
  decor,
}: {
  layout: Layout;
  /** Live map overlays, by visible box id. */
  decor?: CanvasDecor | undefined;
  highlight: Highlight;
  onActivate: NodeProps["onActivate"];
  onBackground: () => void;
  handle?: Ref<CanvasHandle>;
  label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [t, setT] = useState<Transform>({ x: 0, y: 0, k: 1 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [hover, setHover] = useState<string | null>(null);
  const [hint, setHint] = useState(true);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const animate = layout.nodes.length <= 300;

  const fit = useCallback(() => {
    const el = wrap.current;
    if (!el) return;
    const w = el.clientWidth || 800;
    const h = el.clientHeight || 600;
    const k = clamp(Math.min((w - PAD * 2) / Math.max(1, layout.width), (h - PAD * 2) / Math.max(1, layout.height)), MIN_K, 1);
    setT({ k, x: (w - layout.width * k) / 2, y: (h - layout.height * k) / 2 });
  }, [layout.width, layout.height]);

  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    setT((p) => {
      const k = clamp(p.k * factor, MIN_K, MAX_K);
      const f = k / p.k;
      return { k, x: cx - (cx - p.x) * f, y: cy - (cy - p.y) * f };
    });
  }, []);

  const byId = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout.nodes]);

  useImperativeHandle(
    handle,
    () => ({
      fit,
      zoomBy: (f) => zoomAt(f, size.w / 2, size.h / 2),
      centerOn: (id) => {
        const n = byId.get(id);
        if (!n) return;
        setT((p) => ({ ...p, x: size.w / 2 - (n.x + n.width / 2) * p.k, y: size.h / 2 - (n.y + n.height / 2) * p.k }));
      },
    }),
    [fit, zoomAt, size, byId],
  );

  // Fit when the layout's bounds change a lot (first render, direction change); keep the view otherwise.
  const fitted = useRef<string>("");
  useEffect(() => {
    const key = `${layout.direction}`;
    if (fitted.current !== key) {
      fitted.current = key;
      fit();
    }
  }, [layout.direction, fit]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, [zoomAt]);

  const edgeById = useMemo(() => new Map(layout.edges.map((e) => [e.id, e])), [layout.edges]);
  /** A bundle is "touched" by a node when it is one of its ends or the end of one of its imports. */
  const touches = (b: PositionedBundle, id: string | null): boolean =>
    id !== null &&
    (b.from === id || b.to === id || b.members.some((m) => { const e = edgeById.get(m); return e !== undefined && (e.from === id || e.to === id); }));
  /** Cross-folder imports are drawn one by one only for the file in focus; folders carry the rest. */
  const showEdge = (e: PositionedEdge): boolean =>
    e.routed !== false ||
    highlight.path.has(e.id) ||
    (highlight.selected !== null && (e.from === highlight.selected || e.to === highlight.selected)) ||
    (hover !== null && (e.from === hover || e.to === hover));
  const bundleClass = (b: PositionedBundle): string => {
    const c = ["rmv-edge", "rmv-bundle"];
    if (b.cycle) c.push("rmv-ecyc");
    if (b.typeOnly) c.push("rmv-etype");
    const sel = touches(b, highlight.selected);
    if (sel) c.push("rmv-bsel");
    else if (highlight.related || highlight.path.size) c.push("rmv-fade");
    if (touches(b, hover)) c.push("rmv-ehover");
    return c.join(" ");
  };
  const containers = layout.nodes.filter((n) => n.expanded);
  const leaves = layout.nodes.filter((n) => !n.expanded);
  const nodeState = (id: string): string => {
    const c: string[] = [];
    if (id === highlight.selected) c.push("rmv-sel");
    if (highlight.pathNodes.has(id)) c.push("rmv-onpath");
    if (highlight.cycleNodes.has(id)) c.push("rmv-incycle");
    if (highlight.related && !highlight.related.has(id)) c.push("rmv-fade");
    return c.join(" ");
  };

  // Background dots every 24 map units, coarser when zoomed far out so they never turn to noise.
  let grid = 24 * t.k;
  while (grid < 12) grid *= 4;

  // Minimap
  const mmW = 160;
  const mmH = 100;
  const mk = Math.min(mmW / Math.max(1, layout.width), mmH / Math.max(1, layout.height));
  const view = { x: -t.x / t.k, y: -t.y / t.k, w: size.w / t.k, h: size.h / t.k };

  return (
    <div
      ref={wrap}
      className={`rmv-canvas ${density(t.k)}${hover ? " rmv-hovering" : ""}`}
      onPointerDown={(e) => {
        if ((e.target as Element).closest(".rmv-minimap, .rmv-node, .rmv-hint")) return;
        drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y, moved: false };
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        setT((p) => ({ ...p, x: d.tx + dx, y: d.ty + dy }));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) onBackground();
      }}
    >
      <svg className="rmv-svg" role="group" aria-label={label} width="100%" height="100%">
        <defs>
          <pattern
            id="rmv-grid"
            patternUnits="userSpaceOnUse"
            width={grid}
            height={grid}
            x={t.x % grid}
            y={t.y % grid}
          >
            <circle cx={1} cy={1} r={1} className="rmv-griddot" />
          </pattern>
          {(["a", "acyc", "aout", "ain", "apath"] as const).map((id) => (
            <marker key={id} id={`rmv-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0L10 5L0 10z" className={`rmv-m-${id}`} />
            </marker>
          ))}
        </defs>
        <rect width="100%" height="100%" fill="url(#rmv-grid)" aria-hidden="true" />
        <g transform={`translate(${t.x} ${t.y}) scale(${t.k})`}>
          {containers.map((n) => (
            <NodeView key={n.id} n={n} state={nodeState(n.id)} animate={animate} onActivate={onActivate} onHover={setHover} touchedAt={decor?.touched.get(n.id)} touchedAge={decor ? decor.now - (decor.touched.get(n.id) ?? decor.now) : 0} flagCount={decor?.flags.get(n.id)} />
          ))}
          <g className="rmv-edges" aria-hidden="true">
            {(layout.bundles ?? []).map((b) => {
              if (b.points.length < 2) return null;
              const cls = bundleClass(b);
              const mid = b.points[Math.floor((b.points.length - 1) / 2)]!;
              const next = b.points[Math.floor((b.points.length - 1) / 2) + 1] ?? mid;
              const label = compact(b.count);
              return (
                <g key={b.id}>
                  <path
                    d={roundedPath(b.points, 14)}
                    className={cls}
                    strokeWidth={Math.min(7, 1.5 + Math.log2(Math.max(1, b.count)))}
                    markerEnd={`url(#rmv-${b.cycle ? "acyc" : "a"})`}
                  />
                  {b.count > 1 && (
                    <g transform={`translate(${(mid[0] + next[0]) / 2} ${(mid[1] + next[1]) / 2})`} className="rmv-bcount">
                      <rect x={-(label.length * 3.5 + 7)} y={-9} width={label.length * 7 + 14} height={18} rx={9} />
                      <text y={4} textAnchor="middle">
                        {label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
            {layout.edges.map((e) => {
              if (e.points.length < 2 || !showEdge(e)) return null;
              const cls = edgeClass(e, highlight, hover);
              const marker = cls.includes("rmv-epath")
                ? "apath"
                : cls.includes("rmv-eout")
                  ? "aout"
                  : cls.includes("rmv-ein")
                    ? "ain"
                    : e.cycle
                      ? "acyc"
                      : "a";
              const d = roundedPath(e.points);
              const step = highlight.path.get(e.id);
              const mid = e.points[Math.floor(e.points.length / 2)]!;
              return (
                <g key={e.id}>
                  <path d={d} className={cls} strokeWidth={e.count > 1 ? Math.min(5, 1 + Math.log2(e.count)) : 1.25} markerEnd={`url(#rmv-${marker})`} />
                  {step !== undefined && (
                    <g transform={`translate(${mid[0]} ${mid[1]})`} className="rmv-step">
                      <circle r={9} />
                      <text y={4} textAnchor="middle">
                        {step}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
          {leaves.map((n) => (
            <NodeView key={n.id} n={n} state={nodeState(n.id)} animate={animate} onActivate={onActivate} onHover={setHover} touchedAt={decor?.touched.get(n.id)} touchedAge={decor ? decor.now - (decor.touched.get(n.id) ?? decor.now) : 0} flagCount={decor?.flags.get(n.id)} />
          ))}
        </g>
      </svg>
      {hint && (
        <div className="rmv-hint" role="note">
          <span>
            <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
              <path d="M1 4h17" />
              <path d="M15 1l4 3-4 3" />
            </svg>
            <span>
              Arrows point to what a folder or file imports<span className="rmv-hint-more">. Numbers count the imports. Click a folder to open it</span>.
            </span>
          </span>
          <button type="button" aria-label="Hide this hint" onClick={() => setHint(false)}>
            ×
          </button>
        </div>
      )}
      <svg
        className="rmv-minimap"
        width={mmW}
        height={mmH}
        aria-label="Minimap. Click to move the view."
        role="img"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - r.left) / mk;
          const y = (e.clientY - r.top) / mk;
          setT((p) => ({ ...p, x: size.w / 2 - x * p.k, y: size.h / 2 - y * p.k }));
        }}
      >
        {containers.map((n) => (
          <rect
            key={n.id}
            x={n.x * mk}
            y={n.y * mk}
            width={Math.max(1, n.width * mk)}
            height={Math.max(1, n.height * mk)}
            rx={2}
            className="rmv-mm-group"
            style={n.color >= 0 ? { fill: `var(--rm-group-${(n.color % 8) + 1})`, stroke: `var(--rm-group-${(n.color % 8) + 1})` } : undefined}
          />
        ))}
        {leaves.map((n) => (
          <rect key={n.id} x={n.x * mk} y={n.y * mk} width={Math.max(1, n.width * mk)} height={Math.max(1, n.height * mk)} className="rmv-mm-node" />
        ))}
        <rect x={view.x * mk} y={view.y * mk} width={view.w * mk} height={view.h * mk} className="rmv-mm-view" />
      </svg>
    </div>
  );
}

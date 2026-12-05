"use client";

import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { Layout, PositionedEdge, PositionedNode } from "@repomind/layout";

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

function density(k: number): string {
  if (k < 0.2) return "rmv-z0";
  if (k < 0.35) return "rmv-z1";
  if (k < 0.6) return "rmv-z2";
  return "rmv-z3";
}

interface NodeProps {
  n: PositionedNode;
  state: string;
  animate: boolean;
  onActivate: (n: PositionedNode, how: "click" | "double" | "space" | "enter") => void;
  onHover: (id: string | null) => void;
}

const NodeView = memo(function NodeView({ n, state, animate, onActivate, onHover }: NodeProps) {
  const tint = n.color >= 0 ? `var(--rm-group-${(n.color % 8) + 1})` : "var(--rm-border-strong)";
  const label =
    n.kind === "file" ? `${n.path}` : n.kind === "group" ? `Folder ${n.path || n.label}, ${n.count} files` : n.label;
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
        <rect width={n.width} height={n.height} rx={12} style={{ fill: tint, stroke: tint }} className="rmv-box" />
        <text x={12} y={23} className="rmv-t">
          {n.label}
        </text>
        <text x={n.width - 12} y={23} className="rmv-tm" textAnchor="end">
          {compact(n.count)} {n.count === 1 ? "file" : "files"}
        </text>
      </g>
    );
  }
  if (n.kind === "group" || n.kind === "packages") {
    const chip = compact(n.count);
    const chipW = Math.max(22, chip.length * 7 + 12);
    return (
      <g {...common} {...interactive}>
        <rect width={n.width} height={n.height} rx={12} className="rmv-box" style={n.kind === "group" ? { fill: tint, stroke: tint } : undefined} />
        <text x={16} y={n.height / 2 + 5} className="rmv-t">
          {n.label}
        </text>
        <rect x={n.width - chipW - 12} y={n.height / 2 - 10} width={chipW} height={20} rx={10} className="rmv-chip" />
        <text x={n.width - 12 - chipW / 2} y={n.height / 2 + 4} className="rmv-tm" textAnchor="middle">
          {chip}
        </text>
      </g>
    );
  }
  if (n.kind === "file") {
    return (
      <g {...common} {...interactive}>
        <title>{n.path}</title>
        <rect width={n.width} height={n.height} rx={4} className="rmv-box" />
        <text x={12} y={n.sublabel ? 19 : 27} className="rmv-tf">
          {n.label}
        </text>
        {n.sublabel && (
          <text x={12} y={34} className="rmv-tm rmv-sub">
            {n.sublabel}
          </text>
        )}
        {n.entry && <circle cx={0} cy={n.height / 2} r={4} className="rmv-entry" />}
        {n.hotspot && <circle cx={n.width - 8} cy={8} r={3} className="rmv-hot" />}
      </g>
    );
  }
  return (
    <g {...common} {...interactive}>
      <rect width={n.width} height={n.height} rx={n.height / 2} className="rmv-box" />
      <text x={n.width / 2} y={n.height / 2 + 4} className="rmv-tp" textAnchor="middle">
        {n.label}
      </text>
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
}: {
  layout: Layout;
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

  // Minimap
  const mmW = 160;
  const mmH = 100;
  const mk = Math.min(mmW / Math.max(1, layout.width), mmH / Math.max(1, layout.height));
  const view = { x: -t.x / t.k, y: -t.y / t.k, w: size.w / t.k, h: size.h / t.k };

  return (
    <div
      ref={wrap}
      className={`rmv-canvas ${density(t.k)}`}
      onPointerDown={(e) => {
        if ((e.target as Element).closest(".rmv-minimap, .rmv-node")) return;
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
          {(["a", "acyc", "aout", "ain", "apath"] as const).map((id) => (
            <marker key={id} id={`rmv-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0L10 5L0 10z" className={`rmv-m-${id}`} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${t.x} ${t.y}) scale(${t.k})`}>
          {containers.map((n) => (
            <NodeView key={n.id} n={n} state={nodeState(n.id)} animate={animate} onActivate={onActivate} onHover={setHover} />
          ))}
          <g className="rmv-edges" aria-hidden="true">
            {layout.edges.map((e) => {
              if (e.points.length < 2) return null;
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
              const d = e.points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
              const step = highlight.path.get(e.id);
              const mid = e.points[Math.floor(e.points.length / 2)]!;
              return (
                <g key={e.id}>
                  <path d={d} className={cls} strokeWidth={e.count > 1 ? Math.min(6, 1 + Math.log2(e.count)) : 1.25} markerEnd={`url(#rmv-${marker})`} />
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
            <NodeView key={n.id} n={n} state={nodeState(n.id)} animate={animate} onActivate={onActivate} onHover={setHover} />
          ))}
        </g>
      </svg>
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
        {leaves.map((n) => (
          <rect key={n.id} x={n.x * mk} y={n.y * mk} width={Math.max(1, n.width * mk)} height={Math.max(1, n.height * mk)} className="rmv-mm-node" />
        ))}
        <rect x={view.x * mk} y={view.y * mk} width={view.w * mk} height={view.h * mk} className="rmv-mm-view" />
      </svg>
    </div>
  );
}

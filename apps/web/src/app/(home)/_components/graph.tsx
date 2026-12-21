"use client";

/**
 * An example import graph that re-lights itself for each lens: Map, Trace, Cycles, Hotspots
 * and Paths. Edges are importer → imported; pulses travel along lit edges in that direction.
 * Illustration only (an example project), drawn in SVG with CSS and SMIL motion.
 */

export type LensKey = "map" | "trace" | "cycles" | "hotspots" | "paths";

type N = { x: number; y: number; label: string; pkg?: boolean };

const NODES: N[] = [
  { x: 105, y: 70, label: "app/page.tsx" },
  { x: 105, y: 215, label: "app/layout.tsx" },
  { x: 105, y: 360, label: "api/cart/route.ts" },
  { x: 315, y: 95, label: "components/cart.tsx" },
  { x: 315, y: 235, label: "hooks/use-cart.ts" },
  { x: 315, y: 370, label: "ui/button.tsx" },
  { x: 525, y: 80, label: "lib/session.ts" },
  { x: 525, y: 215, label: "lib/auth.ts" },
  { x: 525, y: 360, label: "lib/utils.ts" },
  { x: 700, y: 140, label: "lib/db.ts" },
  { x: 700, y: 300, label: "zod", pkg: true },
];

const EDGES: [number, number][] = [
  [0, 3], [0, 5], [1, 6], [1, 8], [2, 6], [2, 9], [3, 4], [4, 3], [3, 5],
  [5, 8], [4, 8], [3, 8], [6, 7], [7, 6], [6, 9], [7, 10], [9, 10],
];

const FOCUS = 6; // lib/session.ts
const CYCLE = new Set(["3>4", "4>3", "6>7", "7>6"]);
const PATH = ["0>3", "3>4", "4>8"];
const PATH_NODES = new Set([0, 3, 4, 8]);
const indeg = NODES.map((_, i) => EDGES.filter(([, t]) => t === i).length);
const HOT = new Set([8, 6, 3]);

function curve(a: N, b: N) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const k = 0.16;
  return `M${a.x},${a.y} Q${mx - (b.y - a.y) * k},${my + (b.x - a.x) * k} ${b.x},${b.y}`;
}

type Tone = "dim" | "base" | "in" | "out" | "red" | "path";
type Palette = {
  stroke: Record<Tone, string>;
  node: Record<"on" | "dim" | "focus" | "hot" | "red" | "path", { fill: string; stroke: string; text: string }>;
  glow: string;
  badge: string;
  badgeText: string;
};

const DARK: Palette = {
  stroke: { dim: "rgba(255,255,255,.06)", base: "rgba(255,255,255,.24)", in: "#8fb5e3", out: "#d97757", red: "#f0566a", path: "#e8926f" },
  node: {
    on: { fill: "#141210", stroke: "rgba(255,255,255,.18)", text: "rgba(255,255,255,.88)" },
    dim: { fill: "#0b0a09", stroke: "rgba(255,255,255,.06)", text: "rgba(255,255,255,.3)" },
    focus: { fill: "#2a1812", stroke: "#d97757", text: "#fff" },
    hot: { fill: "#2a1812", stroke: "#e8926f", text: "#fff" },
    red: { fill: "#2a1016", stroke: "#f0566a", text: "#fff" },
    path: { fill: "#2a1812", stroke: "#e8926f", text: "#fff" },
  },
  glow: "#e8926f",
  badge: "#e8926f",
  badgeText: "#1a0a10",
};

const LIGHT: Palette = {
  stroke: { dim: "rgba(26,10,16,.07)", base: "rgba(26,10,16,.26)", in: "#3e6cc4", out: "#b8862b", red: "#c23b3b", path: "#b8862b" },
  node: {
    on: { fill: "#ffffff", stroke: "#d9d3cd", text: "#1a0a10" },
    dim: { fill: "#faf9f7", stroke: "#ece8e4", text: "rgba(26,10,16,.32)" },
    focus: { fill: "#fbf3e2", stroke: "#b8862b", text: "#1a0a10" },
    hot: { fill: "#fbf3e2", stroke: "#d97757", text: "#1a0a10" },
    red: { fill: "#fcecec", stroke: "#c23b3b", text: "#1a0a10" },
    path: { fill: "#fbf3e2", stroke: "#b8862b", text: "#1a0a10" },
  },
  glow: "#e8926f",
  badge: "#2a0f18",
  badgeText: "#fff",
};

function edgeTone(lens: LensKey, f: number, t: number): Tone {
  const id = `${f}>${t}`;
  switch (lens) {
    case "map":
      return "base";
    case "trace":
      return t === FOCUS ? "in" : f === FOCUS ? "out" : "dim";
    case "cycles":
      return CYCLE.has(id) ? "red" : "dim";
    case "hotspots":
      return HOT.has(t) ? "base" : "dim";
    case "paths":
      return PATH.includes(id) ? "path" : "dim";
  }
}

function nodeState(lens: LensKey, i: number): "on" | "dim" | "focus" | "hot" | "red" | "path" {
  switch (lens) {
    case "map":
      return "on";
    case "trace":
      return i === FOCUS ? "focus" : EDGES.some(([f, t]) => (t === FOCUS && f === i) || (f === FOCUS && t === i)) ? "on" : "dim";
    case "cycles":
      return [3, 4, 6, 7].includes(i) ? "red" : "dim";
    case "hotspots":
      return HOT.has(i) ? "hot" : "dim";
    case "paths":
      return PATH_NODES.has(i) ? "path" : "dim";
  }
}


export function LensGraph({ lens, theme = "dark", id = "g" }: { lens: LensKey; theme?: "dark" | "light"; id?: string }) {
  const P = theme === "dark" ? DARK : LIGHT;
  const STROKE = P.stroke;
  return (
    <svg viewBox="0 0 800 430" className="h-auto w-full" role="img" aria-label={`Example import graph, ${lens} lens`}>
      <defs>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor={P.glow} stopOpacity=".55" />
          <stop offset="1" stopColor={P.glow} stopOpacity="0" />
        </radialGradient>
      </defs>
      <g fill="none" strokeLinecap="round">
        {EDGES.map(([f, t], n) => {
          const tone = edgeTone(lens, f, t);
          const lit = tone !== "dim" && tone !== "base";
          return (
            <path
              key={n}
              id={`${id}-e-${n}`}
              d={curve(NODES[f]!, NODES[t]!)}
              stroke={STROKE[tone]}
              strokeWidth={lit ? 2.2 : 1.4}
              strokeDasharray={lit ? "6 8" : undefined}
              className={`transition-[stroke,stroke-width] duration-700 ${lit ? "animate-hm-flow" : ""}`}
            />
          );
        })}
      </g>
      <g key={lens}>
        {EDGES.map(([f, t], n) => {
          const tone = edgeTone(lens, f, t);
          if (tone === "dim" || (lens === "map" && n % 3 !== 0)) return null;
          return (
            <circle key={n} r={lens === "map" ? 2.6 : 3.4} fill={tone === "base" ? (theme === "dark" ? "#fff" : "#1a0a10") : STROKE[tone]} opacity="0">
              <set attributeName="opacity" to="1" begin={`${(n % 5) * 0.35}s`} />
              <animateMotion dur={`${1.8 + (n % 3) * 0.5}s`} begin={`${(n % 5) * 0.35}s`} repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.35 1">
                <mpath href={`#${id}-e-${n}`} />
              </animateMotion>
            </circle>
          );
        })}
      </g>
      {NODES.map((nd, i) => {
        const st = nodeState(lens, i);
        const s = P.node[st];
        const w = nd.label.length * 7.9 + 30;
        const grow = lens === "hotspots" && HOT.has(i) ? 1 + indeg[i]! * 0.04 : 1;
        return (
          <g key={nd.label} transform={`translate(${nd.x},${nd.y})`}>
            <g className="transition-transform duration-700 ease-out-expo" style={{ transform: `scale(${grow})` }}>
              {(st === "hot" || st === "focus") && <circle r={w * 0.6} fill={`url(#${id}-glow)`} className="animate-hm-pulse-glow origin-center [transform-box:fill-box]" />}
              <rect
                x={-w / 2}
                y={-17}
                width={w}
                height={34}
                rx={nd.pkg ? 17 : 10}
                fill={s.fill}
                stroke={s.stroke}
                strokeWidth={1.2}
                strokeDasharray={nd.pkg ? "4 3" : undefined}
                className="transition-[fill,stroke] duration-700"
              />
              <text y={4.5} textAnchor="middle" fill={s.text} fontSize="13.5" className="font-hm-mono transition-[fill] duration-700">
                {nd.label}
              </text>
              {lens === "hotspots" && HOT.has(i) && (
                <g transform={`translate(${w / 2 - 2},-17)`}>
                  <rect x={-14} y={-10} width={28} height={18} rx={9} fill={P.badge} />
                  <text y={3} textAnchor="middle" fontSize="10.5" fontWeight="700" fill={P.badgeText}>
                    {indeg[i]}
                  </text>
                </g>
              )}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

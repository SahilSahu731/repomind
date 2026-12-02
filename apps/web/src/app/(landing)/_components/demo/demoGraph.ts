/** Illustrative example app shared by the landing page demos. Not a real analysis. */

export type Kind = "entry" | "route" | "component" | "lib";
export interface DemoNode {
  id: string;
  label: string;
  kind: Kind;
  x: number;
  y: number;
}

export const NODES: DemoNode[] = [
  { id: "page", label: "app/page.tsx", kind: "entry", x: 110, y: 60 },
  { id: "layout", label: "app/layout.tsx", kind: "entry", x: 330, y: 60 },
  { id: "api", label: "api/route.ts", kind: "route", x: 550, y: 60 },
  { id: "header", label: "Header.tsx", kind: "component", x: 110, y: 180 },
  { id: "button", label: "Button.tsx", kind: "component", x: 330, y: 180 },
  { id: "auth", label: "lib/auth.ts", kind: "lib", x: 550, y: 180 },
  { id: "utils", label: "lib/utils.ts", kind: "lib", x: 220, y: 300 },
  { id: "db", label: "lib/db.ts", kind: "lib", x: 470, y: 300 },
];

/** [from, to]: `from` imports `to`. */
export const EDGES: [string, string][] = [
  ["page", "header"],
  ["page", "button"],
  ["layout", "header"],
  ["layout", "auth"],
  ["api", "auth"],
  ["api", "db"],
  ["header", "button"],
  ["header", "utils"],
  ["button", "utils"],
  ["auth", "db"],
  ["db", "auth"],
  ["auth", "utils"],
  ["db", "utils"],
];

export const CYCLE = new Set(["auth", "db"]);
export const byId = new Map(NODES.map((n) => [n.id, n]));
export const NODE_W = 132;
export const NODE_H = 40;

export function edgePath(a: DemoNode, b: DemoNode, bend = 0) {
  const y1 = a.y + (b.y > a.y ? NODE_H / 2 : b.y < a.y ? -NODE_H / 2 : 0);
  const y2 = b.y + (a.y > b.y ? NODE_H / 2 : a.y < b.y ? -NODE_H / 2 : 0);
  return `M${a.x},${y1} Q${(a.x + b.x) / 2 + bend},${(y1 + y2) / 2} ${b.x},${y2}`;
}

export const cycleBend = (from: string, to: string) => (CYCLE.has(from) && CYCLE.has(to) ? (from === "auth" ? 40 : -40) : 0);

/** How many files import each file. */
export const IMPORTERS = (() => {
  const counts = new Map<string, number>();
  for (const [, to] of EDGES) counts.set(to, (counts.get(to) ?? 0) + 1);
  return counts;
})();
export const MAX_IN = Math.max(...IMPORTERS.values());

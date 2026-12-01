"use client";

import { useMemo, useState } from "react";

/** Interactive preview of a RepoMind map. Illustrative data only; nothing is fetched. */

type Kind = "entry" | "route" | "component" | "lib";
interface DemoNode {
  id: string;
  label: string;
  kind: Kind;
  x: number;
  y: number;
}

const NODES: DemoNode[] = [
  { id: "page", label: "app/page.tsx", kind: "entry", x: 110, y: 70 },
  { id: "layout", label: "app/layout.tsx", kind: "entry", x: 330, y: 70 },
  { id: "api", label: "api/route.ts", kind: "route", x: 550, y: 70 },
  { id: "header", label: "Header.tsx", kind: "component", x: 110, y: 190 },
  { id: "button", label: "Button.tsx", kind: "component", x: 330, y: 190 },
  { id: "auth", label: "lib/auth.ts", kind: "lib", x: 550, y: 190 },
  { id: "utils", label: "lib/utils.ts", kind: "lib", x: 220, y: 310 },
  { id: "db", label: "lib/db.ts", kind: "lib", x: 470, y: 310 },
];

/** [from, to]: `from` imports `to`. */
const EDGES: [string, string][] = [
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

const CYCLE = new Set(["auth", "db"]);
const TABS = ["Map", "Cycles", "Hotspots"] as const;
type Tab = (typeof TABS)[number];

const byId = new Map(NODES.map((n) => [n.id, n]));
const W = 132;
const H = 40;

function edgePath(a: DemoNode, b: DemoNode, bend = 0) {
  const x1 = a.x;
  const y1 = a.y + (b.y > a.y ? H / 2 : b.y < a.y ? -H / 2 : 0);
  const x2 = b.x;
  const y2 = b.y + (a.y > b.y ? H / 2 : a.y < b.y ? -H / 2 : 0);
  const mx = (x1 + x2) / 2 + bend;
  const my = (y1 + y2) / 2;
  return `M${x1},${y1} Q${mx},${my} ${x2},${y2}`;
}

export function MapDemo() {
  const [tab, setTab] = useState<Tab>("Map");
  const [selected, setSelected] = useState<string>("auth");
  const [hovered, setHovered] = useState<string | null>(null);
  const focus = hovered ?? selected;

  const importers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const [, to] of EDGES) counts.set(to, (counts.get(to) ?? 0) + 1);
    return counts;
  }, []);
  const maxIn = Math.max(...importers.values());

  const imports = EDGES.filter(([f]) => f === focus).map(([, t]) => t);
  const importedBy = EDGES.filter(([, t]) => t === focus).map(([f]) => f);
  const related = new Set([focus, ...imports, ...importedBy]);

  function nodeState(id: string) {
    if (tab === "Cycles") return CYCLE.has(id) ? "hot" : "dim";
    if (tab === "Hotspots") return "heat";
    return related.has(id) ? (id === focus ? "focus" : "near") : "dim";
  }
  function edgeState(from: string, to: string) {
    if (tab === "Cycles") return CYCLE.has(from) && CYCLE.has(to) ? "hot" : "dim";
    if (tab === "Hotspots") return "dim";
    return from === focus || to === focus ? "near" : "dim";
  }

  const focusNode = byId.get(focus)!;

  return (
    <div className="pm-demo">
      <div className="pm-demo-bar">
        <div className="pm-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="pm-demo-url" aria-label="Example RepoMind URL">
          <span className="pm-muted">repomind.dev/</span>acme/storefront
        </div>
        <div className="pm-tabs" role="tablist" aria-label="Map views">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "is-active" : undefined}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="pm-demo-body">
        <svg viewBox="0 0 660 370" className="pm-graph" role="img" aria-label="Dependency map of an example app">
          <defs>
            <marker id="pm-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" className="pm-arrowhead" />
            </marker>
          </defs>
          {EDGES.map(([from, to]) => {
            const a = byId.get(from)!;
            const b = byId.get(to)!;
            const bend = CYCLE.has(from) && CYCLE.has(to) ? (from === "auth" ? 40 : -40) : 0;
            return (
              <path
                key={`${from}-${to}`}
                d={edgePath(a, b, bend)}
                className={`pm-edge is-${edgeState(from, to)}`}
                markerEnd="url(#pm-arrow)"
              />
            );
          })}
          {NODES.map((n) => {
            const heat = (importers.get(n.id) ?? 0) / maxIn;
            return (
              <g
                key={n.id}
                className={`pm-node is-${nodeState(n.id)} kind-${n.kind}`}
                transform={`translate(${n.x - W / 2},${n.y - H / 2})`}
                style={tab === "Hotspots" ? ({ "--heat": heat } as React.CSSProperties) : undefined}
                tabIndex={0}
                role="button"
                aria-label={`${n.label}${selected === n.id ? ", selected" : ""}`}
                onClick={() => {
                  setTab("Map");
                  setSelected(n.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setTab("Map");
                    setSelected(n.id);
                  }
                }}
                onMouseEnter={() => setHovered(n.id)}
                onMouseLeave={() => setHovered(null)}
              >
                <rect width={W} height={H} rx={10} />
                <circle cx={16} cy={H / 2} r={4} className="pm-node-dot" />
                <text x={28} y={H / 2 + 4.5}>
                  {n.label}
                </text>
              </g>
            );
          })}
        </svg>

        <aside className="pm-inspector" aria-live="polite">
          {tab === "Map" && (
            <>
              <p className="pm-kicker">{focusNode.kind}</p>
              <p className="pm-file">{focusNode.label}</p>
              <dl>
                <div>
                  <dt>Imports</dt>
                  <dd>{imports.length ? imports.map((id) => <code key={id}>{byId.get(id)!.label}</code>) : "—"}</dd>
                </div>
                <div>
                  <dt>Imported by</dt>
                  <dd>
                    {importedBy.length ? importedBy.map((id) => <code key={id}>{byId.get(id)!.label}</code>) : "—"}
                  </dd>
                </div>
              </dl>
              <p className="pm-hint">Click any file to trace it.</p>
            </>
          )}
          {tab === "Cycles" && (
            <>
              <p className="pm-kicker pm-warn">1 cycle found</p>
              <p className="pm-file">lib/auth.ts ⇄ lib/db.ts</p>
              <p className="pm-note">
                These two files import each other. Changes to either one can break the other, and bundlers may load
                them in a surprising order.
              </p>
            </>
          )}
          {tab === "Hotspots" && (
            <>
              <p className="pm-kicker">Most depended on</p>
              <ol className="pm-rank">
                {[...importers.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 4)
                  .map(([id, c]) => (
                    <li key={id}>
                      <code>{byId.get(id)!.label}</code>
                      <span>{c} importers</span>
                    </li>
                  ))}
              </ol>
              <p className="pm-note">Touch these carefully: a change here ripples through the app.</p>
            </>
          )}
        </aside>
      </div>
      <p className="pm-demo-foot">Interactive preview · illustrative data</p>
    </div>
  );
}

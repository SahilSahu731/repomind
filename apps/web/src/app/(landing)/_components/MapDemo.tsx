"use client";

import { useMemo, useState } from "react";
import { byId, CYCLE, cycleBend, EDGES, edgePath, NODE_H, NODE_W, NODES } from "./demoGraph";

const TABS = ["Trace", "Cycles", "Hotspots"] as const;
type Tab = (typeof TABS)[number];

/** Interactive preview of a RepoMind map with three lenses. Illustrative data only. */
export function MapDemo() {
  const [tab, setTab] = useState<Tab>("Trace");
  const [selected, setSelected] = useState("auth");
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

  const nodeState = (id: string) =>
    tab === "Cycles" ? (CYCLE.has(id) ? "hot" : "dim") : tab === "Hotspots" ? "heat" : related.has(id) ? (id === focus ? "focus" : "near") : "dim";
  const edgeState = (from: string, to: string) =>
    tab === "Cycles" ? (CYCLE.has(from) && CYCLE.has(to) ? "hot" : "dim") : tab === "Hotspots" ? "dim" : from === focus || to === focus ? "near" : "dim";

  const pick = (id: string) => {
    setTab("Trace");
    setSelected(id);
  };
  const focusNode = byId.get(focus)!;

  return (
    <div className="lx-window">
      <div className="lx-window-bar">
        <div className="lx-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="lx-window-url">
          <span>repomind.dev/</span>acme/storefront
        </div>
        <div className="lx-seg" role="tablist" aria-label="Map lens">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "is-on" : undefined} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="lx-map">
        <svg viewBox="0 0 660 360" className="lx-graph" role="img" aria-label="Dependency map of an example app">
          <defs>
            <marker id="lx-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
            </marker>
          </defs>
          {EDGES.map(([from, to]) => (
            <path
              key={`${from}-${to}`}
              d={edgePath(byId.get(from)!, byId.get(to)!, cycleBend(from, to))}
              className={`lx-edge is-${edgeState(from, to)}`}
              markerEnd="url(#lx-arrow)"
            />
          ))}
          {NODES.map((n) => (
            <g
              key={n.id}
              className={`lx-node is-${nodeState(n.id)} kind-${n.kind}`}
              transform={`translate(${n.x - NODE_W / 2},${n.y - NODE_H / 2})`}
              style={tab === "Hotspots" ? ({ "--heat": (importers.get(n.id) ?? 0) / maxIn } as React.CSSProperties) : undefined}
              tabIndex={0}
              role="button"
              aria-pressed={selected === n.id}
              aria-label={n.label}
              onClick={() => pick(n.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pick(n.id);
                }
              }}
              onMouseEnter={() => setHovered(n.id)}
              onMouseLeave={() => setHovered(null)}
            >
              <rect width={NODE_W} height={NODE_H} rx={10} />
              <circle cx={16} cy={NODE_H / 2} r={4} className="lx-node-dot" />
              <text x={28} y={NODE_H / 2 + 4.5}>
                {n.label}
              </text>
            </g>
          ))}
        </svg>

        <aside className="lx-inspect" aria-live="polite">
          {tab === "Trace" && (
            <>
              <p className="lx-kicker">{focusNode.kind}</p>
              <p className="lx-inspect-file">{focusNode.label}</p>
              <div className="lx-inspect-row">
                <span>Imports</span>
                <div>{imports.length ? imports.map((id) => <code key={id}>{byId.get(id)!.label}</code>) : <em>nothing</em>}</div>
              </div>
              <div className="lx-inspect-row">
                <span>Imported by</span>
                <div>{importedBy.length ? importedBy.map((id) => <code key={id}>{byId.get(id)!.label}</code>) : <em>nobody, it’s an entry</em>}</div>
              </div>
              <p className="lx-inspect-hint">Hover or click any file to trace it.</p>
            </>
          )}
          {tab === "Cycles" && (
            <>
              <p className="lx-kicker lx-red">1 cycle found</p>
              <p className="lx-inspect-file">lib/auth.ts ⇄ lib/db.ts</p>
              <p className="lx-inspect-note">
                These files import each other. Change one and the other can break, and load order becomes a guessing game.
              </p>
            </>
          )}
          {tab === "Hotspots" && (
            <>
              <p className="lx-kicker">Most depended on</p>
              <ol className="lx-rank">
                {[...importers.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 4)
                  .map(([id, c]) => (
                    <li key={id}>
                      <code>{byId.get(id)!.label}</code>
                      <span className="lx-bar" style={{ "--w": c / maxIn } as React.CSSProperties} />
                      <span>{c}</span>
                    </li>
                  ))}
              </ol>
              <p className="lx-inspect-note">Touch these carefully: a change here ripples everywhere.</p>
            </>
          )}
        </aside>
      </div>
      <p className="lx-window-foot">Interactive preview · illustrative data</p>
    </div>
  );
}

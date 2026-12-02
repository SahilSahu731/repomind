"use client";

import { useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { CycleGlyph, HotspotGlyph, TraceGlyph } from "../icons/Glyphs";
import { byId, CYCLE, cycleBend, EDGES, edgePath, IMPORTERS, MAX_IN, NODE_H, NODE_W, NODES } from "./demoGraph";

const LENSES = [
  { key: "Trace", Glyph: TraceGlyph },
  { key: "Cycles", Glyph: CycleGlyph },
  { key: "Hotspots", Glyph: HotspotGlyph },
] as const;
type Lens = (typeof LENSES)[number]["key"];

/** Interactive preview of a RepoMind map with three lenses. Illustrative data only. */
export function MapDemo() {
  const [lens, setLens] = useState<Lens>("Trace");
  const [selected, setSelected] = useState("auth");
  const [hovered, setHovered] = useState<string | null>(null);
  const focus = hovered ?? selected;

  const imports = EDGES.filter(([f]) => f === focus).map(([, t]) => t);
  const importedBy = EDGES.filter(([, t]) => t === focus).map(([f]) => f);

  const nodeState = (id: string) => {
    if (lens === "Cycles") return CYCLE.has(id) ? "hot" : "dim";
    if (lens === "Hotspots") return "heat";
    if (id === focus) return "focus";
    if (imports.includes(id)) return "out";
    if (importedBy.includes(id)) return "in";
    return "dim";
  };
  const edgeState = (from: string, to: string) => {
    if (lens === "Cycles") return CYCLE.has(from) && CYCLE.has(to) ? "hot" : "dim";
    if (lens === "Hotspots") return "dim";
    if (from === focus) return "out";
    if (to === focus) return "in";
    return "dim";
  };

  const pick = (id: string) => {
    setLens("Trace");
    setSelected(id);
  };
  const focusNode = byId.get(focus)!;

  return (
    <div className="lx-window" data-glow>
      <div className="lx-window-bar">
        <div className="lx-window-url">
          <BrandMark className="lx-window-mark" />
          <span>repomind.dev/</span>acme/storefront
        </div>
        <div className="lx-lens" role="tablist" aria-label="Map lens">
          {LENSES.map(({ key, Glyph }) => (
            <button key={key} role="tab" aria-selected={lens === key} className={lens === key ? "is-on" : undefined} onClick={() => setLens(key)}>
              <Glyph size={16} />
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className={`lx-map lens-${lens.toLowerCase()}`}>
        <svg viewBox="0 0 660 360" className="lx-graph" role="group" aria-label="Dependency map of an example app">
          <defs>
            {["out", "in", "hot", "dim"].map((k) => (
              <marker key={k} id={`lx-arrow-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" className={`lx-arrowhead is-${k}`} />
              </marker>
            ))}
          </defs>
          {EDGES.map(([from, to]) => {
            const s = edgeState(from, to);
            return (
              <path
                key={`${from}-${to}`}
                d={edgePath(byId.get(from)!, byId.get(to)!, cycleBend(from, to))}
                className={`lx-edge is-${s}`}
                markerEnd={`url(#lx-arrow-${s})`}
              />
            );
          })}
          {NODES.map((n) => (
            <g
              key={n.id}
              className={`lx-node is-${nodeState(n.id)} kind-${n.kind}`}
              transform={`translate(${n.x - NODE_W / 2},${n.y - NODE_H / 2})`}
              style={lens === "Hotspots" ? ({ "--heat": (IMPORTERS.get(n.id) ?? 0) / MAX_IN } as React.CSSProperties) : undefined}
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
              <rect className="lx-node-halo" x={-6} y={-6} width={NODE_W + 12} height={NODE_H + 12} rx={14} />
              <rect width={NODE_W} height={NODE_H} rx={9} />
              <circle cx={16} cy={NODE_H / 2} r={4} className="lx-node-dot" />
              <text x={28} y={NODE_H / 2 + 4.5}>
                {n.label}
              </text>
            </g>
          ))}
        </svg>

        <aside className="lx-inspect" aria-live="polite">
          {lens === "Trace" && (
            <div key={focus} className="lx-inspect-body">
              <p className="lx-inspect-kind">{focusNode.kind}</p>
              <p className="lx-inspect-file">{focusNode.label}</p>
              <dl>
                <div className="is-out">
                  <dt>Imports</dt>
                  <dd>{imports.length ? imports.map((id) => <code key={id}>{byId.get(id)!.label}</code>) : <em>nothing</em>}</dd>
                </div>
                <div className="is-in">
                  <dt>Imported by</dt>
                  <dd>{importedBy.length ? importedBy.map((id) => <code key={id}>{byId.get(id)!.label}</code>) : <em>nobody, it’s an entry</em>}</dd>
                </div>
              </dl>
              <p className="lx-inspect-hint">Hover or click any file to trace it.</p>
            </div>
          )}
          {lens === "Cycles" && (
            <div key="cycles" className="lx-inspect-body">
              <p className="lx-inspect-kind is-red">1 cycle found</p>
              <p className="lx-inspect-file">lib/auth.ts ⇄ lib/db.ts</p>
              <p className="lx-inspect-note">These files import each other. Change one and the other can break, and load order becomes a guessing game.</p>
            </div>
          )}
          {lens === "Hotspots" && (
            <div key="hot" className="lx-inspect-body">
              <p className="lx-inspect-kind">Most depended on</p>
              <ol className="lx-rank">
                {[...IMPORTERS.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 4)
                  .map(([id, c], n) => (
                    <li key={id} style={{ "--w": c / MAX_IN, "--n": n } as React.CSSProperties}>
                      <code>{byId.get(id)!.label}</code>
                      <span className="lx-bar" />
                      <span className="lx-rank-n">{c}</span>
                    </li>
                  ))}
              </ol>
              <p className="lx-inspect-note">Touch these carefully: a change here ripples everywhere.</p>
            </div>
          )}
        </aside>
      </div>
      <p className="lx-window-foot">
        <span>Interactive preview</span>
        <span className="lx-legend">
          <i className="is-out" /> imports <i className="is-in" /> imported by <i className="is-hot" /> cycle
        </span>
      </p>
    </div>
  );
}

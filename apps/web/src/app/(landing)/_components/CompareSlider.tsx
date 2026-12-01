"use client";

import { useRef, useState } from "react";
import { byId, cycleBend, EDGES, edgePath, NODE_H, NODE_W, NODES } from "./demoGraph";

const RAW = `// app/layout.tsx
import { Header } from "../components/Header";
import { getSession } from "@/lib/auth";

// api/route.ts
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

// lib/auth.ts
import { db } from "./db";
import { cn } from "./utils";

// lib/db.ts
import { getSession } from "./auth";
import { cn } from "./utils";

// components/Header.tsx
import { Button } from "./Button";
import { cn } from "@/lib/utils";

// components/Button.tsx
import { cn } from "@/lib/utils";

// app/page.tsx
import { Header } from "@/components/Header";
import { Button } from "@/components/Button";`;

/** Drag the handle: raw import statements on the left, the map RepoMind draws on the right. */
export function CompareSlider() {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);

  const moveTo = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };

  return (
    <div
      ref={box}
      className="lx-compare"
      style={{ "--pos": `${pos}%` } as React.CSSProperties}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        moveTo(e.clientX);
      }}
      onPointerMove={(e) => e.buttons === 1 && moveTo(e.clientX)}
    >
      <div className="lx-compare-side lx-compare-after" aria-hidden="true">
        <svg viewBox="0 0 660 360" className="lx-graph">
          {EDGES.map(([f, t]) => (
            <path key={`${f}${t}`} d={edgePath(byId.get(f)!, byId.get(t)!, cycleBend(f, t))} className="lx-edge is-near" />
          ))}
          {NODES.map((n) => (
            <g key={n.id} className={`lx-node is-calm kind-${n.kind}`} transform={`translate(${n.x - NODE_W / 2},${n.y - NODE_H / 2})`}>
              <rect width={NODE_W} height={NODE_H} rx={10} />
              <circle cx={16} cy={NODE_H / 2} r={4} className="lx-node-dot" />
              <text x={28} y={NODE_H / 2 + 4.5}>
                {n.label}
              </text>
            </g>
          ))}
        </svg>
        <span className="lx-compare-tag is-right">With RepoMind</span>
      </div>
      <div className="lx-compare-side lx-compare-before" aria-hidden="true">
        <pre>{RAW}</pre>
        <span className="lx-compare-tag">Reading imports by hand</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        className="lx-compare-range"
        aria-label="Compare raw imports with the RepoMind map"
      />
      <div className="lx-compare-handle" aria-hidden="true">
        <span>⟷</span>
      </div>
    </div>
  );
}

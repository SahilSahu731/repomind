/**
 * Small animated diagrams, one per lens. Pure SVG + CSS; they start moving when their
 * panel is revealed and hold still for reduced motion.
 */

const Node = ({ x, y, label, cls = "" }: { x: number; y: number; label: string; cls?: string }) => (
  <g className={`la-node ${cls}`} transform={`translate(${x},${y})`}>
    <rect x={-58} y={-17} width={116} height={34} rx={8} />
    <text y={4.5} textAnchor="middle">
      {label}
    </text>
  </g>
);

export function TraceArt() {
  return (
    <svg viewBox="0 0 420 300" className="la la-trace" aria-hidden="true">
      <path className="la-edge is-in" d="M80 50 Q140 110 186 132" />
      <path className="la-edge is-in" d="M80 150 L150 150" />
      <path className="la-edge is-in" d="M80 250 Q140 190 186 168" />
      <path className="la-edge is-out" d="M270 150 Q320 80 340 60" />
      <path className="la-edge is-out" d="M270 150 Q320 220 340 240" />
      <Node x={60} y={50} label="page.tsx" cls="is-in" />
      <Node x={60} y={150} label="layout.tsx" cls="is-in" />
      <Node x={60} y={250} label="route.ts" cls="is-in" />
      <Node x={210} y={150} label="lib/auth.ts" cls="is-focus" />
      <Node x={360} y={44} label="lib/db.ts" cls="is-out" />
      <Node x={360} y={256} label="lib/utils.ts" cls="is-out" />
    </svg>
  );
}

export function CycleArt() {
  return (
    <svg viewBox="0 0 420 300" className="la la-cycle" aria-hidden="true">
      <path className="la-edge is-hot" d="M150 130 C 190 60, 230 60, 270 130 M270 170 C 230 240, 190 240, 150 170" />
      <path className="la-orbit" d="M150 130 C 190 60, 230 60, 270 130 L270 170 C 230 240, 190 240, 150 170 Z" />
      <circle r="5" className="la-runner">
        <animateMotion dur="3.2s" repeatCount="indefinite" path="M150 130 C 190 60, 230 60, 270 130 L270 170 C 230 240, 190 240, 150 170 Z" />
      </circle>
      <Node x={110} y={150} label="lib/auth.ts" cls="is-hot" />
      <Node x={310} y={150} label="lib/db.ts" cls="is-hot" />
      <text x="210" y="56" textAnchor="middle" className="la-caption">imports</text>
      <text x="210" y="254" textAnchor="middle" className="la-caption">imports back</text>
    </svg>
  );
}

const SPOKES: [number, number, string][] = [
  [60, 46, "Header.tsx"],
  [360, 46, "Button.tsx"],
  [52, 150, "auth.ts"],
  [368, 150, "db.ts"],
  [60, 254, "page.tsx"],
  [360, 254, "Card.tsx"],
];

export function HotspotArt() {
  return (
    <svg viewBox="0 0 420 300" className="la la-hot" aria-hidden="true">
      {[0, 1, 2].map((n) => (
        <circle key={n} cx={210} cy={150} r={40} className="la-ring" style={{ "--n": n } as React.CSSProperties} />
      ))}
      {SPOKES.map(([x, y], n) => (
        <path key={n} className="la-edge is-heat" d={`M${x + (x < 210 ? 58 : -58)} ${y} Q${(x + 210) / 2} ${(y + 150) / 2 + (y === 150 ? 0 : 12)} ${210 + (x < 210 ? -58 : 58)} 150`} />
      ))}
      {SPOKES.map(([x, y, l]) => (
        <Node key={l} x={x} y={y} label={l} />
      ))}
      <Node x={210} y={150} label="lib/utils.ts" cls="is-heat" />
    </svg>
  );
}

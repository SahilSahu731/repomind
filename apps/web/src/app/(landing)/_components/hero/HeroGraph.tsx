/**
 * Decorative dependency graph behind the hero. Edges draw themselves in, a few clay pulses
 * travel along imports, and a radial mask keeps the centre clear for the headline.
 * Server-rendered SVG; motion is SMIL + CSS and is switched off for reduced motion.
 */

type P = [number, number, string?];

const NODES: P[] = [
  [96, 150, "src/index.ts"],
  [236, 262],
  [118, 400, "core/Ky.ts"],
  [290, 492],
  [82, 590],
  [352, 664, "utils/merge.ts"],
  [1344, 138, "app/layout.tsx"],
  [1212, 250],
  [1330, 384],
  [1160, 470, "lib/auth.ts"],
  [1378, 580],
  [1100, 660, "lib/db.ts"],
  [520, 74],
  [930, 62, "api/route.ts"],
  [610, 724],
  [850, 710, "hooks/useMap.ts"],
];

const EDGES: [number, number][] = [
  [0, 1], [1, 2], [0, 2], [2, 3], [3, 4], [3, 5], [4, 5], [1, 12], [12, 13],
  [6, 7], [7, 8], [6, 8], [8, 9], [9, 10], [9, 11], [10, 11], [7, 13],
  [5, 14], [14, 15], [15, 11], [3, 14], [9, 15],
];

const PULSES = [0, 3, 9, 13, 18, 19, 15];

function curve(a: P, b: P) {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const k = 0.18;
  return `M${a[0]},${a[1]} Q${mx - dy * k},${my + dx * k} ${b[0]},${b[1]}`;
}

export function HeroGraph() {
  return (
    <svg className="lx-hero-graph" viewBox="0 0 1440 760" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <g className="lx-hg-edges">
        {EDGES.map(([f, t], n) => (
          <path
            key={n}
            id={`lx-hg-${n}`}
            d={curve(NODES[f]!, NODES[t]!)}
            pathLength={1}
            style={{ "--n": n } as React.CSSProperties}
          />
        ))}
      </g>
      <g className="lx-hg-pulses">
        {PULSES.map((e, n) => (
          <circle key={e} r="3.5" opacity="0">
            <set attributeName="opacity" to="1" begin={`${1.6 + n * 0.7}s`} />
            <animateMotion dur={`${4 + (n % 3) * 1.4}s`} begin={`${1.6 + n * 0.7}s`} repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.65 0 0.35 1">
              <mpath href={`#lx-hg-${e}`} />
            </animateMotion>
          </circle>
        ))}
      </g>
      <g className="lx-hg-nodes">
        {NODES.map(([x, y, label], n) => (
          <g key={n} transform={`translate(${x},${y})`} style={{ "--n": n } as React.CSSProperties}>
            <circle r={label ? 6 : 4.5} className="lx-hg-ring" />
            <circle r={label ? 2.5 : 1.8} className="lx-hg-core" />
            {label && (
              <text x={x > 720 ? -14 : 14} y={4} textAnchor={x > 720 ? "end" : "start"}>
                {label}
              </text>
            )}
          </g>
        ))}
      </g>
    </svg>
  );
}

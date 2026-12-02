import { CountUp } from "../motion/CountUp";

const STATS = [
  { to: 1.8, decimals: 1, suffix: "s", label: "to map sindresorhus/ky end to end, clone to picture" },
  { to: 99.95, decimals: 2, suffix: "%", label: "import agreement with the reference resolver on the benchmark repos" },
  { to: 0, decimals: 0, suffix: "", label: "AI guesses. Every edge is an import statement you can open and read" },
];

/** Three numbers, separated by hairlines, counted up the first time they are seen. */
export function Stats() {
  return (
    <section className="lx-wrap lx-stats" aria-label="RepoMind in numbers">
      {STATS.map((s, n) => (
        <div key={s.label} className="lx-stat" data-reveal style={{ "--d": n * 120 } as React.CSSProperties}>
          <p className="lx-stat-v">
            <CountUp to={s.to} decimals={s.decimals} suffix={s.suffix} />
          </p>
          <p className="lx-stat-l">{s.label}</p>
        </div>
      ))}
    </section>
  );
}

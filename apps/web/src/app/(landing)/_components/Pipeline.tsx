"use client";

import { useEffect, useRef, useState } from "react";

const STEPS = [
  {
    name: "Clone",
    title: "A shallow clone, nothing more",
    body: "We fetch one commit of the default branch into a throwaway folder. No history, no secrets.",
    log: ["$ git clone --depth 1 github.com/sindresorhus/ky", "  receiving objects: 100% (214/214)", "  ✓ checked out 4f1c2e9 in 0.4s"],
  },
  {
    name: "Parse",
    title: "Every import, read for real",
    body: "A real parser reads import, export, require and dynamic import() in every JS and TS file.",
    log: ["→ parsing 61 files", "  source/index.ts        6 imports", "  source/core/Ky.ts      9 imports", "  ✓ 312 import statements"],
  },
  {
    name: "Resolve",
    title: "Aliases and workspaces, understood",
    body: "tsconfig paths, package.json exports and monorepo workspaces resolve to the right file.",
    log: ["→ resolving specifiers", "  '../utils/merge.js' → source/utils/merge.ts", "  'ky' (workspace)     → source/index.ts", "  ✓ 99.95% resolved"],
  },
  {
    name: "Lay out",
    title: "A layout a human can read",
    body: "Files are grouped by folder and layered by dependency, so arrows mostly flow one way.",
    log: ["→ layered layout", "  41 nodes · 7 groups · 96 edges", "  ✓ crossings minimised in 0.3s"],
  },
  {
    name: "Render",
    title: "Ready to explore and share",
    body: "The map is stored and served as an interactive page, plus SVG, PNG, Mermaid and DOT.",
    log: ["→ rendering", "  map.svg   38 KB", "  map.png  112 KB", "  ✓ done in 1.8s total"],
  },
];

/** Click (or wait for) each stage of the analysis; a terminal replays what happens there. */
export function Pipeline() {
  const [active, setActive] = useState(0);
  const [lines, setLines] = useState(0);
  const [auto, setAuto] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Type the log one line at a time, then move on to the next stage while auto-play is on.
  useEffect(() => {
    if (!visible) return;
    const total = STEPS[active]!.log.length;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(
      () => {
        if (reduce) setLines(total);
        else if (lines < total) setLines(lines + 1);
        else if (auto) {
          setActive((active + 1) % STEPS.length);
          setLines(0);
        }
      },
      lines < total ? 380 : 1600,
    );
    return () => clearTimeout(t);
  }, [visible, active, lines, auto]);

  const step = STEPS[active]!;
  return (
    <div className="lx-pipe" ref={ref}>
      <ol className="lx-pipe-rail" role="tablist" aria-label="Analysis stages">
        {STEPS.map((s, i) => (
          <li key={s.name}>
            <button
              role="tab"
              aria-selected={i === active}
              className={i === active ? "is-on" : i < active ? "is-done" : undefined}
              onClick={() => {
                setAuto(false);
                setActive(i);
                setLines(0);
              }}
            >
              <span className="lx-pipe-n">{String(i + 1).padStart(2, "0")}</span>
              {s.name}
              {i === active && auto && <span key={active} className="lx-pipe-timer" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ol>
      <div className="lx-pipe-body">
        <div className="lx-pipe-copy" key={active}>
          <h3>{step.title}</h3>
          <p>{step.body}</p>
          {!auto && (
            <button className="lx-link" onClick={() => setAuto(true)}>
              Resume auto-play
            </button>
          )}
        </div>
        <div className="lx-term" aria-label={`${step.name} log`}>
          <div className="lx-term-bar">
            <span />
            <span />
            <span />
            <em>worker · {step.name.toLowerCase()}</em>
          </div>
          <pre>
            {step.log.slice(0, lines).map((l, i) => (
              <span key={i} className={l.includes("✓") ? "ok" : l.startsWith("$") ? "cmd" : undefined}>
                {l}
                {"\n"}
              </span>
            ))}
            <span className="lx-caret" aria-hidden="true" />
          </pre>
        </div>
      </div>
    </div>
  );
}

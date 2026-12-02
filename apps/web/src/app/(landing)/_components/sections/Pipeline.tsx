"use client";

import { useEffect, useRef, useState } from "react";
import { CloneGlyph, LayoutGlyph, ParseGlyph, RenderGlyph, ResolveGlyph } from "../icons/Glyphs";

const LINE_MS = 360;
const HOLD_MS = 1800;

const STEPS = [
  {
    name: "Clone",
    Glyph: CloneGlyph,
    title: "A shallow clone, nothing more",
    body: "We fetch one commit of the default branch into a throwaway folder. No history, no secrets, deleted when we’re done.",
    log: [
      "$ git clone --depth 1 github.com/sindresorhus/ky",
      "  receiving objects: 100% (214/214)",
      "  ✓ checked out 4f1c2e9 in 0.4s",
    ],
  },
  {
    name: "Parse",
    Glyph: ParseGlyph,
    title: "Every import, read for real",
    body: "A real parser reads import, export, require and dynamic import() in every JavaScript and TypeScript file.",
    log: [
      "→ parsing 61 files",
      "  source/index.ts        6 imports",
      "  source/core/Ky.ts      9 imports",
      "  ✓ 312 import statements",
    ],
  },
  {
    name: "Resolve",
    Glyph: ResolveGlyph,
    title: "Aliases and workspaces, understood",
    body: "tsconfig paths, package.json exports and monorepo workspaces all resolve to the file they really point at.",
    log: [
      "→ resolving specifiers",
      "  '../utils/merge.js' → source/utils/merge.ts",
      "  'ky' (workspace)     → source/index.ts",
      "  ✓ 99.95% resolved",
    ],
  },
  {
    name: "Lay out",
    Glyph: LayoutGlyph,
    title: "A layout a human can read",
    body: "Files are grouped by folder and layered by dependency, so arrows mostly flow one way.",
    log: ["→ layered layout", "  41 nodes · 7 groups · 96 edges", "  ✓ crossings minimised in 0.3s"],
  },
  {
    name: "Render",
    Glyph: RenderGlyph,
    title: "Ready to explore and share",
    body: "The map is stored and served as an interactive page, plus SVG, PNG, Mermaid and DOT.",
    log: ["→ rendering", "  map.svg   38 KB", "  map.png  112 KB", "  ✓ done in 1.8s total"],
  },
];

/** Click (or wait for) each stage of the analysis; a terminal types out what happens there. */
export function Pipeline() {
  const [active, setActive] = useState(0);
  const [lines, setLines] = useState(0);
  const [auto, setAuto] = useState(true);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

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
      lines < total ? LINE_MS : HOLD_MS,
    );
    return () => clearTimeout(t);
  }, [visible, active, lines, auto]);

  const step = STEPS[active]!;
  return (
    <div className="lx-pipe" ref={ref} data-reveal>
      <div className="lx-pipe-rail" role="tablist" aria-label="Analysis stages">
        {STEPS.map(({ name, Glyph }, i) => (
          <button
            key={name}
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
            <Glyph size={22} className="lx-pipe-glyph" />
            <span className="lx-pipe-name">{name}</span>
            <span className="lx-pipe-track" aria-hidden="true">
              {i === active && (
                <span
                  key={`${active}-${auto}`}
                  className={auto ? "lx-pipe-timer" : "lx-pipe-timer is-full"}
                  style={{ "--dur": `${STEPS[i]!.log.length * LINE_MS + HOLD_MS}ms` } as React.CSSProperties}
                />
              )}
            </span>
          </button>
        ))}
      </div>
      <div className="lx-pipe-body">
        <div className="lx-pipe-copy" key={active}>
          <h3 className="lx-h3">{step.title}</h3>
          <p>{step.body}</p>
          {!auto && (
            <button className="lx-link" onClick={() => setAuto(true)}>
              Resume auto-play
            </button>
          )}
        </div>
        <div className="lx-term" aria-label={`${step.name} log`} data-glow>
          <div className="lx-term-bar">
            <span className="lx-term-title">worker</span>
            <span className="lx-term-sub">{step.name.toLowerCase()}</span>
            <span className="lx-live" aria-hidden="true" />
          </div>
          <pre>
            {step.log.slice(0, lines).map((l, i) => (
              <span
                key={`${active}-${i}`}
                className={l.includes("✓") ? "ok" : l.startsWith("$") ? "cmd" : undefined}
              >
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

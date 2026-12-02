"use client";

import { useState } from "react";
import { CheckGlyph, CopyGlyph } from "../icons/Glyphs";
import { EDGES } from "../demo/demoGraph";

const ID: Record<string, string> = {
  page: "app/page.tsx",
  layout: "app/layout.tsx",
  api: "api/route.ts",
  header: "components/Header.tsx",
  button: "components/Button.tsx",
  auth: "lib/auth.ts",
  utils: "lib/utils.ts",
  db: "lib/db.ts",
};

const FORMATS = [
  {
    key: "Mermaid",
    ext: ".mmd",
    where: "Paste into any GitHub README or issue. GitHub renders it for you.",
    code: ["graph LR", ...EDGES.map(([f, t]) => `  ${f}["${ID[f]}"] --> ${t}["${ID[t]}"]`)].join("\n"),
  },
  {
    key: "DOT",
    ext: ".dot",
    where: "Feed it to Graphviz or any tool that reads .dot files.",
    code: ["digraph repomind {", "  rankdir=LR;", ...EDGES.map(([f, t]) => `  "${ID[f]}" -> "${ID[t]}";`), "}"].join("\n"),
  },
  {
    key: "Badge",
    ext: ".md",
    where: "A README badge that links to the live map and updates on every push.",
    code: "[![RepoMind map](https://repomind.dev/acme/storefront/badge.svg)](https://repomind.dev/acme/storefront)",
  },
  {
    key: "SVG / PNG",
    ext: ".svg",
    where: "A crisp image for docs, slides and design reviews.",
    code: "curl -o map.svg https://repomind.dev/acme/storefront/map.svg\ncurl -o map.png https://repomind.dev/acme/storefront/map.png",
  },
];

/** Switch export formats and copy the output for the demo app. */
export function ExportPlayground() {
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);
  const f = FORMATS[i]!;

  return (
    <div className="lx-export" data-reveal>
      <div className="lx-export-list" role="tablist" aria-label="Export formats">
        {FORMATS.map((x, n) => (
          <button
            key={x.key}
            role="tab"
            aria-selected={n === i}
            className={n === i ? "is-on" : undefined}
            onClick={() => {
              setI(n);
              setCopied(false);
            }}
          >
            <span className="lx-export-n">{String(n + 1).padStart(2, "0")}</span>
            <span className="lx-export-name">{x.key}</span>
            <span className="lx-export-where">{x.where}</span>
          </button>
        ))}
      </div>
      <div className="lx-export-code" data-glow>
        <div className="lx-term-bar">
          <span className="lx-term-title">storefront{f.ext}</span>
          <span className="lx-term-sub">example output</span>
          <button
            className={`lx-copy ${copied ? "is-done" : ""}`}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(f.code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            {copied ? <CheckGlyph size={15} /> : <CopyGlyph size={15} />}
            <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
        <pre key={i}>
          {f.code.split("\n").map((line, n) => (
            <span key={n} style={{ "--n": n } as React.CSSProperties}>
              {line}
              {"\n"}
            </span>
          ))}
        </pre>
      </div>
    </div>
  );
}

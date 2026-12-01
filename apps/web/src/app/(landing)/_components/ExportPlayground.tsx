"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { EDGES } from "./demoGraph";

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
    where: "Paste into any GitHub README or issue. GitHub renders it.",
    code: ["graph LR", ...EDGES.map(([f, t]) => `  ${f}["${ID[f]}"] --> ${t}["${ID[t]}"]`)].join("\n"),
  },
  {
    key: "DOT",
    where: "Feed to Graphviz or any tool that reads .dot files.",
    code: ["digraph repomind {", "  rankdir=LR;", ...EDGES.map(([f, t]) => `  "${ID[f]}" -> "${ID[t]}";`), "}"].join("\n"),
  },
  {
    key: "Badge",
    where: "A README badge that links to the live map and updates on every push.",
    code: "[![RepoMind map](https://repomind.dev/acme/storefront/badge.svg)](https://repomind.dev/acme/storefront)",
  },
  {
    key: "SVG / PNG",
    where: "Download a crisp image for docs, slides or design reviews.",
    code: "curl -o map.svg https://repomind.dev/acme/storefront/map.svg\ncurl -o map.png https://repomind.dev/acme/storefront/map.png",
  },
];

/** Switch export formats and copy the output for the demo app. */
export function ExportPlayground() {
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);
  const f = FORMATS[i]!;

  return (
    <div className="lx-export">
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
            <span className="lx-export-name">{x.key}</span>
            <span className="lx-export-where">{x.where}</span>
          </button>
        ))}
      </div>
      <div className="lx-export-code">
        <div className="lx-term-bar">
          <span />
          <span />
          <span />
          <em>{f.key.toLowerCase()} · example output</em>
          <button
            className="lx-copy"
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
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <pre key={i}>{f.code}</pre>
      </div>
    </div>
  );
}

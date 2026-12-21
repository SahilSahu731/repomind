"use client";

import { useState } from "react";

type Status = "done" | "building" | "next" | "later";
const STAGES: { code: string; name: string; status: Status; detail: string }[] = [
  { code: "S00", name: "Groundwork", status: "done", detail: "Saved the old work, retired features that didn’t earn their keep, and proved the core technology." },
  { code: "S01", name: "Monorepo", status: "done", detail: "A clean pnpm + Turborepo structure that installs, tests, builds and deploys from one command." },
  { code: "S02", name: "Core engine", status: "done", detail: "A deterministic JS/TS import graph engine with 99.95% agreement on the benchmark repositories." },
  { code: "S03", name: "Layout & renderers", status: "done", detail: "Readable layered layouts, plus SVG, PNG, Mermaid, DOT and badge output." },
  { code: "S04", name: "Data & storage", status: "building", detail: "Postgres schema, a job queue built on Postgres, and artifact storage. Code done, being provisioned." },
  { code: "S05", name: "Worker pipeline", status: "building", detail: "Hosted analysis from request to stored map. Code done, waiting for its first production deploy." },
  { code: "S06", name: "Map viewer", status: "building", detail: "The URL-swap map you can pan, zoom and click through. Code done, private alpha next." },
  { code: "S07", name: "Accounts", status: "building", detail: "GitHub sign-in, a dashboard and settings. Code done, waiting on deploy." },
  { code: "S18", name: "AI coding", status: "building", detail: "Live graph, MCP server for coding agents, the repomind CLI and health checks, agent hooks and a live map. Code done, waiting on the npm release." },
  { code: "S09", name: "Embeds & badges", status: "building", detail: "README diagrams and badges that update themselves. Code done, waiting on deploy." },
  { code: "S10", name: "PR maps", status: "next", detail: "Maps of public pull requests and compares work now. Next: a comment on every pull request through the GitHub App." },
  { code: "S11", name: "Launch v1.0", status: "later", detail: "Public launch of the hosted website." },
];

const LABEL: Record<Status, string> = { done: "Shipped", building: "Building", next: "Up next", later: "Planned" };

/** A build timeline: hover or pick a stage to read what it delivers. */
export function Roadmap() {
  const [i, setI] = useState(STAGES.findIndex((s) => s.status === "next"));
  const done = STAGES.filter((s) => s.status === "done").length;
  const s = STAGES[i]!;
  return (
    <div className="lx-road" data-reveal>
      <div className="lx-road-track" style={{ "--stages": STAGES.length } as React.CSSProperties} role="tablist" aria-label="Build stages">
        <div className="lx-road-line" aria-hidden="true">
          <span style={{ "--fill": (done - 1) / (STAGES.length - 1) } as React.CSSProperties} />
        </div>
        {STAGES.map((st, n) => (
          <button
            key={st.code}
            role="tab"
            aria-selected={n === i}
            aria-label={`${st.code} ${st.name}, ${LABEL[st.status]}`}
            className={`lx-road-dot is-${st.status} ${n === i ? "is-on" : ""}`}
            onClick={() => setI(n)}
            onMouseEnter={() => setI(n)}
          >
            <i aria-hidden="true" />
            <span>{st.code}</span>
          </button>
        ))}
      </div>
      <div className="lx-road-detail" key={s.code}>
        <p className={`lx-road-status is-${s.status}`}>
          <i aria-hidden="true" />
          {LABEL[s.status]}
        </p>
        <h3 className="lx-h3">
          <span>{s.code}</span> {s.name}
        </h3>
        <p>{s.detail}</p>
      </div>
    </div>
  );
}

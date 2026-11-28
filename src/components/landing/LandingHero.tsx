import Link from "next/link";
import { ArrowRight } from "lucide-react";

const headline = "Understand any codebase before you change a line of it.";

const nodes = [
  { x: 60, y: 60, label: "page.tsx", kind: "Entry" },
  { x: 60, y: 240, label: "api/orders", kind: "Entry" },
  { x: 400, y: 60, label: "catalog.ts", kind: "Service" },
  { x: 400, y: 240, label: "orders.ts", kind: "Service" },
];

const edges = [
  "M220 90H400",
  "M220 270H400",
  "M560 90C680 90 640 180 760 180",
  "M560 270C680 270 640 180 760 180",
];

export function LandingHero() {
  return (
    <section className="am-container am-hero" aria-labelledby="hero-title">
      <h1 id="hero-title" className="am-display" aria-label={headline}>
        {headline.split(" ").map((word, i) => (
          <span
            key={`${word}-${i}`}
            className="am-word"
            aria-hidden="true"
            style={{ "--am-i": i } as React.CSSProperties}
          >
            {word}{" "}
          </span>
        ))}
      </h1>
      <div className="am-hero-side am-fade-up">
        <p className="am-lede">
          RepoMind turns an unfamiliar GitHub repository into a clear map of its
          architecture, dependencies, and the best place to start reading.
        </p>
        <div className="am-actions">
          <Link href="/login" className="am-btn am-btn-dark">
            Get started <ArrowRight size={17} />
          </Link>
          <Link href="#analyze" className="am-btn am-btn-ghost">
            Analyze a repository
          </Link>
        </div>
      </div>

      <div className="am-hero-card am-fade-up-late">
        <svg viewBox="0 0 960 360" fill="none" role="img" aria-label="Animated dependency map of a sample repository">
          <g className="am-edges">
            {edges.map((d, i) => (
              <path key={d} id={`am-edge-${i}`} d={d} pathLength={1} style={{ "--am-i": i } as React.CSSProperties} />
            ))}
          </g>
          {edges.map((d, i) => (
            <circle key={`dot-${d}`} r="4" className="am-pulse-dot">
              <animateMotion dur="3.2s" begin={`${1.6 + i * 0.4}s`} repeatCount="indefinite" path={d} />
            </circle>
          ))}
          {nodes.map((n, i) => (
            <g key={n.label} className="am-node-group" style={{ "--am-i": i } as React.CSSProperties}>
              <rect x={n.x} y={n.y} width="160" height="60" rx="12" className="am-node" />
              <text x={n.x + 18} y={n.y + 25} className="am-node-kind">{n.kind}</text>
              <text x={n.x + 18} y={n.y + 45} className="am-node-label">{n.label}</text>
            </g>
          ))}
          <g className="am-node-group" style={{ "--am-i": 4 } as React.CSSProperties}>
            <rect x="760" y="150" width="160" height="60" rx="12" className="am-node am-node-accent" />
            <text x="778" y="175" className="am-node-kind am-on-accent">Data</text>
            <text x="778" y="195" className="am-node-label am-on-accent">db.ts</text>
          </g>
        </svg>
        <div className="am-hero-card-foot">
          <span><span className="am-live" /> Mapping northstar-storefront</span>
          <span>4 layers · 9 connections · 1 suggested starting point</span>
        </div>
      </div>
    </section>
  );
}

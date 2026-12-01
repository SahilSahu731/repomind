import type { Metadata } from "next";
import Link from "next/link";
import { siteConfig } from "@/config/site";
import { Scribble } from "../_components/Scribble";
import { Roadmap } from "../_components/Roadmap";

export const metadata: Metadata = {
  title: "About",
  description: "Why RepoMind exists, what it believes, and how it is being built.",
  alternates: { canonical: "/about" },
};

const BELIEFS = [
  ["Evidence over theatre", "Every arrow on a RepoMind map is an import statement you can open and read. No summaries invented by a model, no vibes."],
  ["Maps before directions", "Before you change a file you should know what depends on it. The map answers that in seconds instead of an afternoon."],
  ["Built for the first hour", "RepoMind doesn’t replace reading code. It makes the first hour of reading deliberate: where to start, what matters, what to leave alone."],
  ["Fast, or it doesn’t exist", "If a map takes minutes, nobody waits for it. The engine is tuned so most repositories are mapped before you finish your coffee sip."],
];

const STACK = [
  ["Engine", "Deterministic TypeScript parser and resolver. Same input, same map, every time."],
  ["Layout", "Layered graph layout with folders as groups, so arrows mostly flow one way."],
  ["Pipeline", "A queue in Postgres and workers that clone, analyse, render and store."],
  ["Output", "Interactive viewer, plus SVG, PNG, Mermaid, DOT and badges."],
];

export default function AboutPage() {
  return (
    <div className="lx-home">
      <section className="lx-hero lx-hero-short">
        <div className="lx-hero-sky" aria-hidden="true">
          <div className="lx-hero-grid" />
        </div>
        <div className="lx-hero-inner">
          <p className="lx-hero-pre lx-enter">About RepoMind</p>
          <h1 className="lx-hero-title lx-about-title lx-enter" style={{ animationDelay: "80ms" }}>
            <span className="lx-grad">Codebases should</span>
            <br />
            introduce themselves.
          </h1>
          <p className="lx-hero-lede lx-enter" style={{ animationDelay: "160ms" }}>
            Every engineer knows the feeling: a new repository, two hundred folders, and no idea where anything starts. RepoMind
            exists for that moment.
          </p>
        </div>
      </section>

      <section className="lx-wrap lx-section lx-story">
        <p className="lx-story-big">
          A codebase is more than a file tree. It’s a set of <Scribble>boundaries</Scribble>, flows and decisions that piled up
          over years. RepoMind draws them, so you can ask better questions and change code with context.
        </p>
      </section>

      <section className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            What we <Scribble>believe.</Scribble>
          </h2>
        </header>
        <div className="lx-rows">
          {BELIEFS.map(([t, d], n) => (
            <details key={t} className="lx-row" open={n === 0}>
              <summary>
                <span className="lx-row-dot" aria-hidden="true" />
                {t}
              </summary>
              <p>{d}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            Built in the <Scribble>open.</Scribble>
          </h2>
          <p>Hover or tap a stage to see what it delivers.</p>
        </header>
        <Roadmap />
      </section>

      <section className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            Under the <Scribble>hood.</Scribble>
          </h2>
        </header>
        <div className="lx-stack">
          {STACK.map(([k, v], n) => (
            <div key={k} className="lx-stack-item" style={{ "--n": n } as React.CSSProperties}>
              <span className="lx-stack-n">0{n + 1}</span>
              <h3>{k}</h3>
              <p>{v}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lx-wrap lx-section">
        <div className="lx-maker">
          <div>
            <p className="lx-kicker">Who’s building it</p>
            <h2 className="lx-h2">
              One engineer, <Scribble>a lot of graphs.</Scribble>
            </h2>
            <p>
              RepoMind is designed and built by Sahil Sahu. Ideas, bugs and pull requests are welcome on GitHub.
            </p>
          </div>
          <div className="lx-actions">
            <a href={siteConfig.links.creator} target="_blank" rel="noreferrer" className="lx-btn lx-btn-white">
              Sahil on GitHub
            </a>
            <Link href="/#search" className="lx-btn lx-btn-glass">
              Try a repository
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

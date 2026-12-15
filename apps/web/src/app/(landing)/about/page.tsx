import type { Metadata } from "next";
import Link from "next/link";
import { siteConfig } from "@/config/site";
import { Roadmap } from "../_components/about/Roadmap";
import { ArrowGlyph, GitHubMark } from "../_components/icons/Glyphs";
import { HeroGraph } from "../_components/hero/HeroGraph";
import { ScrollWords } from "../_components/motion/ScrollWords";
import { SplitWords } from "../_components/motion/SplitWords";
import { SectionHead } from "../_components/ui/SectionHead";

export const metadata: Metadata = {
  title: "About",
  description: "Why RepoMind exists: code is now written faster than anyone can read it. What it believes, and how it is being built.",
  alternates: { canonical: "/about" },
};

const BELIEFS: [string, string][] = [
  ["Evidence over theatre", "Every answer is an import statement you can open and read. No summaries invented by a model, no vibes. Same code in, same graph out."],
  ["Agents need facts, not hunches", "A model that guesses what depends on a file will guess wrong eventually. Give it the graph and it stops guessing."],
  ["Flag the change, not the past", "Every repository has debt. RepoMind only speaks up about what this change introduced, and says how to fix it."],
  ["Fast, or it doesn’t exist", "If an answer takes seconds, an agent won’t ask. Every tool answers in milliseconds, and the graph updates as files are saved."],
];

const STACK: [string, string][] = [
  ["Engine", "Deterministic TypeScript parser and resolver with a parse cache, a live graph, diffs and health checks. Pure: no network, no randomness."],
  ["Live host", "Watches the folder, records sessions locally in .repomind/, and serves the MCP server and a token-guarded local API."],
  ["CLI", "repomind mcp, live, overview, report and check: the same engine in your terminal and in CI."],
  ["Web", "The URL-swap map viewer for public repositories, with layered layouts and SVG, PNG, Mermaid and DOT output."],
];

export default function AboutPage() {
  return (
    <>
      <section className="lx-about-hero">
        <div className="lx-hero-bg" aria-hidden="true">
          <div className="lx-hero-dots" />
          <HeroGraph />
        </div>
        <div className="lx-wrap">
          <p className="lx-eyebrow lx-enter">
            <b>00</b>
            <i />
            About RepoMind
          </p>
          <h1 className="lx-display lx-about-title" data-reveal="words">
            <SplitWords text="Code is written faster" />
            <br />
            <SplitWords text="than it is read." start={4} className="lx-serif" />
          </h1>
          <p className="lx-lede lx-enter" style={{ "--d": 400 } as React.CSSProperties}>
            AI agents now write a large share of the code in many repositories. Nobody, including the agent, holds the whole structure in
            their head. RepoMind keeps it visible, for the agent while it works and for you when it&rsquo;s done.
          </p>
        </div>
      </section>

      <section className="lx-section lx-rule">
        <div className="lx-wrap">
          <ScrollWords
            className="lx-story"
            text="A codebase is more than a file tree. It’s a set of boundaries, flows and decisions that piled up over years, and that an agent can quietly undo in an afternoon. RepoMind reads every import, so the structure is a fact you can check instead of a memory you hope is right."
          />
        </div>
      </section>

      <section className="lx-section lx-rule">
        <div className="lx-wrap">
          <SectionHead index="01" label="Principles" title="What we" accent="believe." />
          <ol className="lx-beliefs">
            {BELIEFS.map(([t, d], n) => (
              <li key={t} data-reveal style={{ "--d": n * 90 } as React.CSSProperties}>
                <span className="lx-beliefs-n">0{n + 1}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lx-section lx-night lx-road-sec">
        <div className="lx-wrap">
          <SectionHead
            index="02"
            label="Roadmap"
            title="Built in the"
            accent="open."
            lede="From the engine to the agent tools to launch. Hover or tap a stage to see what it delivers."
          />
          <Roadmap />
        </div>
      </section>

      <section className="lx-section">
        <div className="lx-wrap">
          <SectionHead index="03" label="Under the hood" title="Four parts," accent="no magic." />
          <dl className="lx-stack">
            {STACK.map(([k, v], n) => (
              <div key={k} data-reveal style={{ "--d": n * 90 } as React.CSSProperties}>
                <dt>
                  <span>0{n + 1}</span>
                  {k}
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="lx-section lx-rule">
        <div className="lx-wrap lx-maker">
          <div>
            <p className="lx-eyebrow" data-reveal="fade">
              <b>04</b>
              <i />
              Who’s building it
            </p>
            <h2 className="lx-h2" data-reveal="words">
              <SplitWords text="One engineer," />{" "}
              <SplitWords text="a lot of graphs." start={2} className="lx-serif" />
            </h2>
          </div>
          <div data-reveal style={{ "--d": 200 } as React.CSSProperties}>
            <p className="lx-lede">RepoMind is designed and built by Sahil Sahu. Ideas, bugs and pull requests are welcome on GitHub.</p>
            <div className="lx-actions">
              <a href={siteConfig.links.creator} target="_blank" rel="noreferrer" className="lx-btn">
                <GitHubMark size={18} />
                Sahil on GitHub
              </a>
              <Link href="/#search" className="lx-link">
                Try a repository <ArrowGlyph size={16} />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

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
  description: "Why RepoMind exists, what it believes, and how it is being built.",
  alternates: { canonical: "/about" },
};

const BELIEFS: [string, string][] = [
  ["Evidence over theatre", "Every arrow on a RepoMind map is an import statement you can open and read. No summaries invented by a model, no vibes."],
  ["Maps before directions", "Before you change a file you should know what depends on it. The map answers that in seconds instead of an afternoon."],
  ["Built for the first hour", "RepoMind doesn’t replace reading code. It makes the first hour of reading deliberate: where to start, what matters, what to leave alone."],
  ["Fast, or it doesn’t exist", "If a map takes minutes, nobody waits for it. The engine is tuned so most repositories are mapped before your coffee cools."],
];

const STACK: [string, string][] = [
  ["Engine", "Deterministic TypeScript parser and resolver. Same input, same map, every time."],
  ["Layout", "Layered graph layout with folders as groups, so arrows mostly flow one way."],
  ["Pipeline", "A queue in Postgres and workers that clone, analyse, render and store."],
  ["Output", "Interactive viewer, plus SVG, PNG, Mermaid, DOT and badges."],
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
            <SplitWords text="Codebases should" />
            <br />
            <SplitWords text="introduce themselves." start={2} className="lx-serif" />
          </h1>
          <p className="lx-lede lx-enter" style={{ "--d": 400 } as React.CSSProperties}>
            Every engineer knows the feeling: a new repository, two hundred folders, and no idea where anything starts. RepoMind exists for
            that moment.
          </p>
        </div>
      </section>

      <section className="lx-section lx-rule">
        <div className="lx-wrap">
          <ScrollWords
            className="lx-story"
            text="A codebase is more than a file tree. It’s a set of boundaries, flows and decisions that piled up over years. RepoMind draws them, so you can ask better questions and change code with context."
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
            lede="Eleven stages from groundwork to launch. Hover or tap a stage to see what it delivers."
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

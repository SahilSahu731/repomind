import type { Metadata } from "next";
import { StructuredData } from "@/components/StructuredData";
import { siteConfig } from "@/config/site";
import { RotatingWord } from "./_components/RotatingWord";
import { RepoSearch } from "./_components/RepoSearch";
import { MapDemo } from "./_components/MapDemo";
import { CompareSlider } from "./_components/CompareSlider";
import { Pipeline } from "./_components/Pipeline";
import { ExportPlayground } from "./_components/ExportPlayground";
import { Scribble } from "./_components/Scribble";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const STATS = [
  ["1.8s", "to map sindresorhus/ky end to end"],
  ["99.95%", "import agreement on the benchmark repos"],
  ["0", "AI guesses: every edge is a real import"],
];

const FAQ = [
  ["Which languages?", "JavaScript and TypeScript today, including path aliases, workspace packages and re-exports. More languages come later."],
  ["Is my code stored?", "No. Repositories are cloned into a temporary folder, analysed, and deleted. Only the map is kept."],
  ["Private repositories?", "Planned through the RepoMind GitHub App. You choose which repositories it can see, and their maps stay private to you."],
  ["What does it cost?", "Public repositories will be free. RepoMind is being rebuilt in the open, so follow along on GitHub."],
];

export default function HomePage() {
  const host = new URL(siteConfig.url).host;
  return (
    <div className="lx-home">
      <StructuredData />

      {/* ── Hero ───────────────────────────────────────────── */}
      <section className="lx-hero">
        <div className="lx-hero-sky" aria-hidden="true">
          <div className="lx-hero-grid" />
        </div>
        <div className="lx-hero-inner">
          <p className="lx-hero-pre lx-enter">
            <span className="lx-live" /> Being rebuilt in the open
          </p>
          <h1 className="lx-hero-title lx-enter" style={{ animationDelay: "80ms" }}>
            <span className="lx-grad">Understand any</span>
            <br />
            <RotatingWord words={["codebase.", "monorepo.", "library.", "pull request."]} />
          </h1>
          <p className="lx-hero-lede lx-enter" style={{ animationDelay: "160ms" }}>
            Swap <code>github.com</code> for <code>{host}</code> and get an interactive map of how every file depends on the
            others. Built from the real imports, not guessed.
          </p>
          <div className="lx-enter" style={{ animationDelay: "240ms", width: "100%" }}>
            <RepoSearch host={host} />
          </div>
        </div>
        <a href="#demo" className="lx-scroll-cue">
          Scroll to explore
          <span aria-hidden="true">
            <span />
          </span>
        </a>
      </section>

      {/* ── Stats ──────────────────────────────────────────── */}
      <section className="lx-wrap lx-stats" aria-label="Numbers">
        {STATS.map(([v, l]) => (
          <div key={l}>
            <p className="lx-stat-v">{v}</p>
            <p className="lx-stat-l">{l}</p>
          </div>
        ))}
      </section>

      {/* ── Demo ───────────────────────────────────────────── */}
      <section id="demo" className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            See the shape <Scribble>before</Scribble> you clone.
          </h2>
          <p>Hover a file to trace what it touches. Switch lenses to find cycles and the files everything leans on.</p>
        </header>
        <MapDemo />
      </section>

      {/* ── Compare ────────────────────────────────────────── */}
      <section className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            Thirteen imports in your head, <Scribble>or one picture?</Scribble>
          </h2>
          <p>Drag the handle. Same app, same imports.</p>
        </header>
        <CompareSlider />
      </section>

      {/* ── Pipeline ───────────────────────────────────────── */}
      <section id="pipeline" className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            From URL to map in <Scribble>seconds.</Scribble>
          </h2>
          <p>Five stages, all real code. Click any stage to replay it.</p>
        </header>
        <Pipeline />
      </section>

      {/* ── Export ─────────────────────────────────────────── */}
      <section id="export" className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            Take the map <Scribble>anywhere.</Scribble>
          </h2>
          <p>READMEs, docs, slides, CI. Pick a format and copy it.</p>
        </header>
        <ExportPlayground />
      </section>

      {/* ── FAQ ────────────────────────────────────────────── */}
      <section className="lx-wrap lx-section">
        <header className="lx-head">
          <h2 className="lx-h2">
            Good <Scribble>questions.</Scribble>
          </h2>
        </header>
        <div className="lx-rows">
          {FAQ.map(([q, a]) => (
            <details key={q} className="lx-row">
              <summary>
                <span className="lx-row-dot" aria-hidden="true" />
                {q}
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

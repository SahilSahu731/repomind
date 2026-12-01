import Link from "next/link";
import { ArrowRight, ArrowUpRight, GitPullRequest, Network, RotateCw, Zap } from "lucide-react";
import { StructuredData } from "@/components/StructuredData";
import { siteConfig } from "@/config/site";
import { MapDemo } from "./_landing/MapDemo";
import { UrlSwap } from "./_landing/UrlSwap";
import "./premium.css";

const CHIPS = [
  { value: "1.8 s", label: "to map sindresorhus/ky" },
  { value: "0 guesses", label: "built from real imports" },
  { value: "4 exports", label: "SVG · PNG · Mermaid · DOT" },
];

const TICKER = ["Clone", "Parse", "Resolve", "Lay out", "Render", "Share"];

const STEPS = [
  {
    n: "01",
    title: "Swap the URL",
    body: "Change github.com to RepoMind in any public repository link. No sign-up, no install.",
  },
  {
    n: "02",
    title: "We read the imports",
    body: "The engine parses every import and resolves path aliases and workspace packages. No AI guessing.",
  },
  {
    n: "03",
    title: "Explore the map",
    body: "Pan, zoom and click through files. See entry points, cycles and the files everything leans on.",
  },
];

const FEATURES = [
  {
    icon: Network,
    title: "Interactive maps",
    body: "A clean, layered layout of how every file connects, with folders grouped and edges you can trace.",
  },
  {
    icon: RotateCw,
    title: "Cycles and hotspots",
    body: "Circular imports and heavily depended-on files are flagged before they surprise you.",
  },
  {
    icon: GitPullRequest,
    title: "Pull request summaries",
    body: "See which parts of the architecture a change touches, posted right on the PR.",
  },
  {
    icon: Zap,
    title: "Living README diagrams",
    body: "Embed a badge or diagram that redraws itself on every push. Export SVG, PNG, Mermaid or DOT.",
  },
];

const FAQ = [
  {
    q: "Which languages are supported?",
    a: "JavaScript and TypeScript today, including path aliases, workspace packages and re-exports. More languages are on the roadmap.",
  },
  {
    q: "Is my code stored?",
    a: "We store the map, not your source. Repositories are cloned into a temporary folder for analysis and deleted afterwards.",
  },
  {
    q: "Does it work with private repositories?",
    a: "Yes, through the RepoMind GitHub App. Only repositories you grant access to are analyzed, and their maps stay private to you.",
  },
  {
    q: "Is it free?",
    a: "Public repositories are free. RepoMind is being rebuilt in the open, so follow along on GitHub.",
  },
];

export default function HomePage() {
  const host = new URL(siteConfig.url).host;
  return (
    <div className="pm-home">
      <StructuredData />

      {/* Hero */}
      <section className="pm-hero">
        <div className="pm-glow" aria-hidden="true" />
        <div className="pm-container pm-hero-inner">
          <p className="pm-pill">
            <span className="pm-pill-dot" /> Being rebuilt in the open
          </p>
          <h1 className="pm-display">
            Understand the code
            <br />
            <em>before</em> you change it.
          </h1>
          <p className="pm-lede">
            RepoMind turns any GitHub repository into an interactive map of how its files depend on each other,
            computed from the real import statements.
          </p>
          <UrlSwap host={host} />
          <div className="pm-actions">
            <a href="#demo" className="pm-btn pm-btn-dark">
              Try the live preview <ArrowRight size={16} aria-hidden="true" />
            </a>
            <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="pm-btn pm-btn-ghost">
              Star on GitHub <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
          <ul className="pm-chips">
            {CHIPS.map((c) => (
              <li key={c.label}>
                <strong>{c.value}</strong>
                <span>{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Demo */}
      <section id="demo" className="pm-container pm-demo-wrap">
        <MapDemo />
      </section>

      {/* Ticker */}
      <div className="pm-ticker" aria-hidden="true">
        <div className="pm-ticker-track">
          {[0, 1].map((k) => (
            <span key={k}>
              {TICKER.map((t) => (
                <span key={t}>
                  {t} <i>·</i>{" "}
                </span>
              ))}
              {TICKER.map((t) => (
                <span key={`${t}2`}>
                  {t} <i>·</i>{" "}
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      {/* How it works */}
      <section className="pm-container pm-section">
        <p className="pm-eyebrow">How it works</p>
        <h2 className="pm-h2">
          One URL.
          <br />
          <em>The whole picture.</em>
        </h2>
        <ol className="pm-steps">
          {STEPS.map((s) => (
            <li key={s.n}>
              <span className="pm-step-n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Features */}
      <section className="pm-band">
        <div className="pm-container pm-section">
          <p className="pm-eyebrow">What you get</p>
          <h2 className="pm-h2">
            Built for the first day
            <br />
            <em>on any codebase.</em>
          </h2>
          <div className="pm-features">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <article key={title} className="pm-card">
                <span className="pm-card-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="pm-container pm-section pm-faq-wrap">
        <div>
          <p className="pm-eyebrow">FAQ</p>
          <h2 className="pm-h2">
            Good
            <br />
            <em>questions.</em>
          </h2>
        </div>
        <div className="pm-faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="pm-container pm-section">
        <div className="pm-cta">
          <h2 className="pm-h2">
            Your next codebase,
            <br />
            <em>already mapped.</em>
          </h2>
          <p>Follow the rebuild and be first to try it when it launches.</p>
          <div className="pm-actions">
            <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="pm-btn pm-btn-light">
              Follow on GitHub <ArrowUpRight size={16} aria-hidden="true" />
            </a>
            <Link href="/about" className="pm-btn pm-btn-outline-light">
              About the project
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

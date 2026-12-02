import Link from "next/link";
import { siteConfig } from "@/config/site";
import { BrandMark } from "@/components/BrandMark";
import { ArrowGlyph, GitHubMark, SparkGlyph } from "../icons/Glyphs";
import { SplitWords } from "../motion/SplitWords";

const COLUMNS: { title: string; links: [string, string][] }[] = [
  { title: "Product", links: [["Live demo", "/#demo"], ["Lenses", "/#lenses"], ["How it works", "/#pipeline"], ["Export formats", "/#export"]] },
  { title: "Project", links: [["About", "/about"], ["Status", "/status"], ["Support", "/support"]] },
  { title: "Legal", links: [["Privacy", "/privacy"], ["Terms", "/terms"], ["Trust", "/trust"], ["Data controls", "/data-controls"]] },
];

/** Dark closing call to action, link columns, and an oversized wordmark that rises into view. */
export function LandingFooter() {
  return (
    <footer className="lx-footer" data-wash="coral">
      <div className="lx-wrap lx-footer-cta">
        <p className="lx-eyebrow lx-footer-kicker" data-reveal="fade">
          <SparkGlyph size={14} className="lx-spin" />
          Still reading this far? Good sign.
        </p>
        <h2 className="lx-display lx-footer-title" data-reveal="words">
          <SplitWords text="Stop guessing." />
          <br />
          <SplitWords text="Start mapping." start={2} className="lx-serif" />
        </h2>
        <div className="lx-footer-cta-row" data-reveal style={{ "--d": 300 } as React.CSSProperties}>
          <p>RepoMind is being rebuilt in the open. Star the repository to follow along and be first to map your code.</p>
          <div className="lx-actions">
            <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="lx-btn lx-btn-light lx-btn-orbit" data-magnet>
              <GitHubMark size={18} />
              Star on GitHub
            </a>
            <Link href="/#search" className="lx-link">
              Try a repository <ArrowGlyph size={16} />
            </Link>
          </div>
        </div>
      </div>

      <div className="lx-wrap lx-footer-grid">
        <div className="lx-footer-brand">
          <Link href="/" className="lx-nav-brand" aria-label="RepoMind home">
            <BrandMark className="lx-nav-mark" />
            <span>RepoMind</span>
          </Link>
          <p>{siteConfig.tagline}</p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <p className="lx-footer-h">{c.title}</p>
            <ul>
              {c.links.map(([label, href]) => (
                <li key={href}>
                  <Link href={href}>{label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="lx-wrap lx-footer-base">
        <span>© {new Date().getFullYear()} RepoMind</span>
        <span>
          Designed and built by{" "}
          <a href={siteConfig.links.creator} target="_blank" rel="noreferrer">
            Sahil Sahu
          </a>
        </span>
      </div>

      <p className="lx-footer-word" aria-hidden="true" data-reveal>
        RepoMind
      </p>
    </footer>
  );
}

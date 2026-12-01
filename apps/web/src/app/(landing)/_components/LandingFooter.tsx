import Link from "next/link";
import { siteConfig } from "@/config/site";
import { BrandMark } from "@/components/BrandMark";

const COLUMNS: { title: string; links: [string, string][] }[] = [
  { title: "Product", links: [["Live demo", "/#demo"], ["How it works", "/#pipeline"], ["Export formats", "/#export"]] },
  { title: "Project", links: [["About", "/about"], ["Status", "/status"], ["Support", "/support"]] },
  {
    title: "Legal",
    links: [["Privacy", "/privacy"], ["Terms", "/terms"], ["Trust", "/trust"], ["Data controls", "/data-controls"]],
  },
];

export function LandingFooter() {
  return (
    <footer className="lx-footer">
      <div className="lx-footer-hero lx-group">
        <p className="lx-footer-kicker">
          <span className="lx-spin" aria-hidden="true">
            ✳
          </span>
          Still reading this far? Good sign.
        </p>
        <h2 className="lx-footer-title">
          Stop guessing.{" "}
          <span className="lx-draw">
            Start mapping.
            <svg viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true">
              <path d="M2 9 C 60 2, 120 2, 180 6 S 270 10, 298 4" />
            </svg>
          </span>
        </h2>
        <p className="lx-footer-sub">
          RepoMind is being rebuilt in the open. Star the repository to follow along and get the first map.
        </p>
        <div className="lx-actions">
          <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="lx-btn lx-btn-white">
            Star on GitHub
          </a>
          <Link href="/#search" className="lx-btn lx-btn-glass">
            Try a repository
          </Link>
        </div>
      </div>

      <div className="lx-footer-grid">
        <div className="lx-footer-brand">
          <BrandMark className="lx-nav-mark" />
          <p>
            <strong>RepoMind</strong>
            <br />
            {siteConfig.tagline}
          </p>
        </div>
        {COLUMNS.map((c) => (
          <div key={c.title}>
            <p className="lx-footer-h">{c.title}</p>
            <ul>
              {c.links.map(([label, href]) => (
                <li key={href}>
                  <Link href={href}>{label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="lx-footer-base">
        <span>© {new Date().getFullYear()} RepoMind</span>
        <span>
          Made by{" "}
          <a href={siteConfig.links.creator} target="_blank" rel="noreferrer">
            Sahil Sahu
          </a>
        </span>
      </div>
    </footer>
  );
}

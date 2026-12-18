import Link from "next/link";
import type { ReactNode } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/site/Logo";
import "@repomind/viewer/viewer.css";
import "../map.css";
import "./compare.css";

/** The header of compare and pull request pages (RM-1204): the repository, then what is compared. */
export function CompareShell({ owner, repo, githubUrl, children }: { owner: string; repo: string; githubUrl: string; children: ReactNode }) {
  return (
    <main className="rm-map-shell rm-dark-default">
      <header className="rm-map-head">
        <Link href="/" className="rm-map-home" aria-label="RepoMind home">
          <Logo size={20} />
        </Link>
        <div className="rm-map-titlewrap">
          <p className="rm-map-title">
            <a href={`https://github.com/${owner}`} rel="noopener">
              {owner}
            </a>
            <span aria-hidden="true"> / </span>
            <Link href={`/${owner}/${repo}`}>
              <strong>{repo}</strong>
            </Link>
          </p>
        </div>
        <div className="rm-map-actions">
          <a className="rm-btn rm-btn-secondary rm-btn-sm rm-map-gh" href={githubUrl} rel="noopener">
            View on GitHub
          </a>
          <AccountMenu />
        </div>
      </header>
      {children}
    </main>
  );
}

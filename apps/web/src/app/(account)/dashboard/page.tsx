import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Compass, GitPullRequest } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { MapRepoForm } from "@/components/MapRepoForm";
import { getOptionalUser } from "@/lib/auth";
import { RecentMaps } from "./RecentMaps";

export const metadata: Metadata = { title: "Home" };

const EXAMPLES = ["vercel/next.js", "shadcn-ui/ui", "honojs/hono"];

/**
 * The app home (RM-0704): a greeting and one input, like a chat app's home; then recent maps and
 * next steps. Signed-in only (the proxy sends everyone else to /login).
 */
export default async function DashboardPage() {
  const user = await getOptionalUser();
  const first = user ? (user.name ?? user.login).split(" ")[0] : null;
  return (
    <div className="dash">
      <header className="dash-hero">
        <BrandMark tight className="dash-mark" />
        <h1>{first ? `Hi, ${first}.` : "Map any repository."}</h1>
        <p>{first ? "Which repository should we map?" : "Paste a GitHub repository to see how its files import each other. No account needed."}</p>
      </header>

      {/* `id="search"`: every "Map a repo" link (/#search, the sidebar) lands here. */}
      <div id="search" className="dash-composer">
        <MapRepoForm label="GitHub repository to map" autoFocus />
        <p className="dash-try">
          <span>Try</span>
          {EXAMPLES.map((s) => (
            <Link key={s} href={`/${s}`} className="dash-chip">
              {s}
            </Link>
          ))}
        </p>
      </div>

      <section aria-labelledby="recent-title" className="dash-section">
        <div className="dash-section-head">
          <h2 id="recent-title">Recent maps</h2>
          <span className="dash-section-note">Kept in this browser</span>
        </div>
        <RecentMaps />
      </section>

      <section aria-labelledby="more-title" className="dash-section">
        <div className="dash-section-head">
          <h2 id="more-title">More from RepoMind</h2>
        </div>
        <ul className="dash-more">
          <li>
            <Link href="/explore" className="dash-tile">
              <Compass size={20} strokeWidth={1.5} aria-hidden="true" className="dash-tile-icon" />
              <strong>Explore featured maps</strong>
              <span>Popular open-source repositories, mapped ahead of time so they open instantly.</span>
            </Link>
          </li>
          <li>
            <div className="dash-tile" aria-disabled="true">
              <GitPullRequest size={20} strokeWidth={1.5} aria-hidden="true" className="dash-tile-icon" />
              <strong>
                A map on every pull request <span className="app-soon">Soon</span>
              </strong>
              <span>Install the GitHub App and each PR gets a comment showing which imports it adds, removes, and breaks.</span>
            </div>
          </li>
          <li>
            <Link href="/-/docs" className="dash-tile">
              <BookOpen size={20} strokeWidth={1.5} aria-hidden="true" className="dash-tile-icon" />
              <strong>
                Read the docs <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
              </strong>
              <span>How maps are computed, what each color means, and the keyboard shortcuts.</span>
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}

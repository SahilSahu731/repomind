import type { Metadata } from "next";
import { Card } from "@repomind/ui";
import { MapRepoForm } from "@/components/MapRepoForm";
import { requireUser } from "@/lib/auth";
import { RecentMaps } from "./RecentMaps";

export const metadata: Metadata = { title: "Dashboard" };

/** Dashboard (RM-0704): greeting, map a repo, recently viewed maps, and the GitHub App call to action. */
export default async function DashboardPage() {
  const user = await requireUser("/dashboard");
  const first = (user.name ?? user.login).split(" ")[0];
  return (
    <>
      <h1>Hi, {first}.</h1>
      {/* `id="search"`: every "Map a repo" link (/#search) lands here once signed in. */}
      <Card className="acct-mapcard">
        <h2 id="search">Map a repository</h2>
        <p className="acct-muted">Paste a GitHub URL or type owner/repo. Public repositories map in about a minute.</p>
        <div className="acct-row">
          <MapRepoForm label="GitHub repository to map" />
        </div>
      </Card>
      <section aria-labelledby="recent-title">
        <h2 id="recent-title">Recently viewed maps</h2>
        <RecentMaps />
      </section>
      <Card>
        <h2>Get a map on every pull request</h2>
        <p className="acct-muted">
          Install the RepoMind GitHub App and each PR gets a comment showing exactly which imports it adds, removes, and breaks.
          You choose which repositories it can see.
        </p>
        <div className="acct-row">
          <span className="rm-btn rm-btn-primary rm-btn-md" aria-disabled="true" title="Coming soon">
            Install the GitHub App (coming soon)
          </span>
        </div>
      </Card>
    </>
  );
}

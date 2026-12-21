import Link from "next/link";
import { Logo } from "@/components/site/Logo";
import { gitHubUrlFor, type MapRoute } from "@repomind/github";
import { Badge, Path } from "@repomind/ui";
import type { SnapshotView } from "@/lib/apiV1/views";
import type { MapStatus } from "@/lib/map/status";
import { AccountMenu } from "@/components/AccountMenu";
import { MapWorkspace } from "./MapWorkspace";
import { RepoOverview } from "./RepoOverview";
import { tabFromSearch } from "./repoTab";
import type { RepoTabItem } from "./RepoTabs";
import "@repomind/viewer/viewer.css";
import "./map.css";

/**
 * Server shell for every map URL shape (RM-0604): a GitHub-style repository header and tabs.
 * Overview holds the plain HTML facts (for crawlers and people without JavaScript); the other
 * tabs are the interactive viewer's views.
 */

/** 12,345 → 12.3k, like GitHub's star counter. */
const compact = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}k` : String(v));

/** The ready snapshot the page can describe: the current commit's, else the latest ready one. */
export function describedSnapshot(status: MapStatus): SnapshotView | null {
  if (status.kind !== "ok") return null;
  const { snapshot, latestReady } = status.status;
  return snapshot?.status === "ready" ? snapshot : latestReady;
}

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function MapShell({ route, status, search = {} }: { route: MapRoute; status: MapStatus; search?: Search }) {
  const where = route.kind === "commit" ? route.sha.slice(0, 7) : route.kind === "repo" ? null : route.rest;
  const snap = describedSnapshot(status);
  const stats = snap?.stats ?? null;
  const info = status.kind === "ok" ? status.status : null;
  const refLabel = info ? info.ref : status.ref || null;
  const sha = snap?.commitSha ?? info?.commitSha ?? null;
  const githubUrl = gitHubUrlFor(route);
  const repository = info?.repository ?? null;

  const tabs: RepoTabItem[] = [
    { id: "overview", label: "Overview" },
    { id: "map", label: "Map" },
    { id: "outline", label: "Files", count: stats?.files ?? null },
    { id: "cycles", label: "Cycles", count: stats?.cycles ?? null },
    { id: "hotspots", label: "Hotspots" },
    { id: "entries", label: "Entry points", count: stats?.entryPoints ?? null },
    { id: "path", label: "Path finder" },
  ];

  return (
    <main className="rm-map-shell rm-dark-default" data-kind={route.kind}>
      <header className="rm-map-head">
        <Link href="/" className="rm-map-home" aria-label="RepoMind home">
          <Logo size={20} />
        </Link>
        <div className="rm-map-titlewrap">
          <svg className="rm-map-repoicon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3.5 2.5h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8zM3.5 11h9M5.5 2.5v8.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
          <h1 className="rm-map-title">
            <a href={`https://github.com/${route.owner}`} rel="noopener">
              {route.owner}
            </a>
            <span aria-hidden="true"> / </span>
            <Link href={`/${route.owner}/${route.repo}`}>
              <strong>{route.repo}</strong>
            </Link>
          </h1>
          {repository && <Badge tone="neutral">{repository.isPrivate ? "Private" : "Public"}</Badge>}
          {repository?.archived && <Badge tone="warning">Archived</Badge>}
        </div>
        <div className="rm-map-actions">
          {(refLabel || sha) && (
            <span className="rm-map-ref" title={sha ?? undefined}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M5 3v10M5 3a1.5 1.5 0 1 0 0 .01M11 6a1.5 1.5 0 1 0 0 .01M11 7.5c0 2.5-6 1.5-6 4.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
              {refLabel && <span>{refLabel}</span>}
              {sha && <code>{sha.slice(0, 7)}</code>}
            </span>
          )}
          {repository?.stars != null && (
            <a className="rm-map-stars" href={githubUrl} rel="noopener" aria-label={`${repository.stars.toLocaleString("en-US")} stars on GitHub`}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="m8 2 1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
              </svg>
              {compact(repository.stars)}
            </a>
          )}
          <Link className="rm-btn rm-btn-ghost rm-btn-sm" href={`/${route.owner}/${route.repo}/compare`}>
            Compare
          </Link>
          <a className="rm-btn rm-btn-secondary rm-btn-sm rm-map-gh" href={githubUrl} rel="noopener">
            View on GitHub
          </a>
          <AccountMenu />
        </div>
        {where && (
          <p className="rm-map-where">
            <Badge tone="neutral">{route.kind}</Badge> <Path path={where} />
          </p>
        )}
      </header>

      <MapWorkspace
        initialTab={tabFromSearch((k) => first(search[k]))}
        tabs={tabs}
        owner={route.owner}
        repo={route.repo}
        gitRef={route.kind === "commit" ? route.sha : status.ref}
        path={status.path}
        isFile={route.kind === "blob"}
        initial={status}
        overview={
          <RepoOverview
            owner={route.owner}
            repo={route.repo}
            description={repository?.description ?? null}
            stars={repository?.stars ?? null}
            defaultBranch={repository?.defaultBranch ?? null}
            gitRef={refLabel}
            commitSha={sha}
            stats={stats}
            githubUrl={githubUrl}
          />
        }
      />
    </main>
  );
}

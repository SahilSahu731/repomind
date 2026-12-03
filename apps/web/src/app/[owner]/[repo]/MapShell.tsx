import Link from "next/link";
import { Logo } from "@/components/site/Logo";
import { gitHubUrlFor, type MapRoute } from "@repomind/github";
import { Badge, Path } from "@repomind/ui";
import type { SnapshotView } from "@/lib/apiV1/views";
import type { MapStatus } from "@/lib/map/status";
import { AccountMenu } from "@/components/AccountMenu";
import { MapClient } from "./MapClient";
import "@repomind/viewer/viewer.css";
import "./map.css";

/**
 * Server shell for every map URL shape (RM-0604): top bar, summary strip, "Start here", and plain
 * HTML facts for crawlers and people without JavaScript. The interactive map mounts in the stage.
 */

const n = (v: number) => v.toLocaleString("en-US");

/** The ready snapshot the page can describe: the current commit's, else the latest ready one. */
export function describedSnapshot(status: MapStatus): SnapshotView | null {
  if (status.kind !== "ok") return null;
  const { snapshot, latestReady } = status.status;
  return snapshot?.status === "ready" ? snapshot : latestReady;
}

function topFolders(paths: string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const parts = p.split("/");
    const dir = parts.length > 2 ? parts.slice(0, 2).join("/") : parts.length > 1 ? parts[0]! : "(root)";
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
}

export function MapShell({ route, status }: { route: MapRoute; status: MapStatus }) {
  const where = route.kind === "commit" ? route.sha.slice(0, 7) : route.kind === "repo" ? null : route.rest;
  const snap = describedSnapshot(status);
  const stats = snap?.stats ?? null;
  const fullName = `${route.owner}/${route.repo}`;
  const info = status.kind === "ok" ? status.status : null;
  const refLabel = info ? info.ref : status.ref || null;
  const sha = snap?.commitSha ?? info?.commitSha ?? null;
  const pathFiles = stats ? [...stats.hotspots.map((h) => h.path), ...stats.entryPointPaths] : [];

  return (
    <main className="rm-map-shell" data-kind={route.kind}>
      <header className="rm-map-head">
        <Link href="/" className="rm-map-home" aria-label="RepoMind home">
          <Logo size={20} />
        </Link>
        <h1 className="rm-map-title">
          <span>{route.owner}</span>
          <span aria-hidden="true"> / </span>
          <strong>{route.repo}</strong>
        </h1>
        {(refLabel || sha) && (
          <span className="rm-map-ref">
            {refLabel && <Badge tone="neutral">{refLabel}</Badge>}
            {sha && <code title={sha}>{sha.slice(0, 7)}</code>}
          </span>
        )}
        {where && (
          <span className="rm-map-where">
            <Badge tone="neutral">{route.kind}</Badge> <Path path={where} />
          </span>
        )}
        <a className="rm-btn rm-btn-secondary rm-btn-sm" href={gitHubUrlFor(route)} rel="noopener">
          View on GitHub
        </a>
        <AccountMenu />
      </header>

      {stats && (
        <p className="rm-map-strip" aria-label="Summary">
          <span>{n(stats.files)} files</span>
          <span>{n(stats.edges)} imports</span>
          <span>{n(stats.packages)} packages</span>
          <span>
            {n(stats.cycles)} {stats.cycles === 1 ? "cycle" : "cycles"}
          </span>
          <span>{n(stats.entryPoints)} entry points</span>
          {stats.frameworks.length > 0 && <span>{stats.frameworks.join(", ")}</span>}
        </p>
      )}

      <section className="rm-map-stage" aria-label="Dependency map">
        <MapClient
          owner={route.owner}
          repo={route.repo}
          gitRef={route.kind === "commit" ? route.sha : status.ref}
          path={status.path}
          isFile={route.kind === "blob"}
          initial={status}
        />
      </section>

      {stats && (
        <section className="rm-map-facts" aria-labelledby="facts-title">
          <h2 id="facts-title">About this map of {fullName}</h2>
          {info?.repository.description && <p>{info.repository.description}</p>}
          <p>
            {fullName} has {n(stats.files)} files ({n(stats.sourceFiles)} source files, {n(stats.loc)} lines) connected by {n(stats.edges)}{" "}
            imports, and uses {n(stats.packages)} external packages. RepoMind found {n(stats.cycles)} dependency{" "}
            {stats.cycles === 1 ? "cycle" : "cycles"} and {n(stats.entryPoints)} entry points.
            {stats.truncated && " This repository hit an analysis limit, so the map is partial."}
          </p>
          <div className="rm-map-cards">
            {stats.entryPointPaths.length > 0 && (
              <div className="rm-card">
                <h3>Start here</h3>
                <ul>
                  {stats.entryPointPaths.slice(0, 5).map((p) => (
                    <li key={p}>
                      <Link href={`/${fullName}/blob/${info?.ref ?? "HEAD"}/${p}`}>
                        <code>{p}</code>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {stats.hotspots.length > 0 && (
              <div className="rm-card">
                <h3>Most imported files</h3>
                <ol>
                  {stats.hotspots.slice(0, 5).map((h) => (
                    <li key={h.path}>
                      <code>{h.path}</code> · imported by {n(h.fanIn)} files
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {pathFiles.length > 0 && (
              <div className="rm-card">
                <h3>Key folders</h3>
                <ul>
                  {topFolders(pathFiles).map(([dir]) => (
                    <li key={dir}>
                      <code>{dir}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

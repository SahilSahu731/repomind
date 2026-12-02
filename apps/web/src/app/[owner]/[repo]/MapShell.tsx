import Link from "next/link";
import { gitHubUrlFor, type MapRoute } from "@repomind/github";
import { Badge, Path } from "@repomind/ui";

/** Server shell for every map URL shape. RM-0604 adds stats and SEO text; RM-0606 mounts the viewer. */
export function MapShell({ route }: { route: MapRoute }) {
  const where = route.kind === "commit" ? route.sha.slice(0, 7) : route.kind === "repo" ? null : route.rest;
  return (
    <main className="rm-map-shell" data-kind={route.kind}>
      <header className="rm-map-head">
        <Link href="/" className="rm-map-home" aria-label="RepoMind home">
          RepoMind
        </Link>
        <h1 className="rm-map-title">
          <span>{route.owner}</span>
          <span aria-hidden="true"> / </span>
          <strong>{route.repo}</strong>
        </h1>
        {where && (
          <span className="rm-map-where">
            <Badge tone="neutral">{route.kind}</Badge> <Path path={where} />
          </span>
        )}
        <a className="rm-btn rm-btn-secondary rm-btn-sm" href={gitHubUrlFor(route)} rel="noopener">
          View on GitHub
        </a>
      </header>
      <section className="rm-map-stage" aria-label="Dependency map" />
    </main>
  );
}

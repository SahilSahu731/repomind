import Link from "next/link";
import type { SnapshotStats } from "@repomind/db";
import { OpenTabButton } from "./OpenTabButton";

/**
 * The Overview tab (server-rendered, so crawlers and people without JavaScript get the facts):
 * headline numbers, languages, where to start, the most imported files, and an About sidebar.
 */

const n = (v: number) => v.toLocaleString("en-US");

const LANGUAGES: Record<string, { label: string; color: string }> = {
  ts: { label: "TypeScript", color: "#5B8DD6" },
  tsx: { label: "TSX", color: "#8FB5E3" },
  js: { label: "JavaScript", color: "#D9B36C" },
  jsx: { label: "JSX", color: "#E3C98F" },
  mjs: { label: "JavaScript", color: "#D9B36C" },
  cjs: { label: "JavaScript", color: "#D9B36C" },
  mts: { label: "TypeScript", color: "#5B8DD6" },
  cts: { label: "TypeScript", color: "#5B8DD6" },
  vue: { label: "Vue", color: "#7EC2B2" },
  svelte: { label: "Svelte", color: "#D97757" },
  css: { label: "CSS", color: "#B9A0D6" },
  scss: { label: "SCSS", color: "#E39A9A" },
  json: { label: "JSON", color: "#A8A29A" },
};

/** File counts per language, merged by label, largest first. */
function languageShares(languages: Record<string, number>) {
  const merged = new Map<string, { label: string; color: string; files: number }>();
  for (const [ext, files] of Object.entries(languages)) {
    const meta = LANGUAGES[ext] ?? { label: ext.toUpperCase(), color: "#6E6862" };
    const cur = merged.get(meta.label) ?? { ...meta, files: 0 };
    cur.files += files;
    merged.set(meta.label, cur);
  }
  const all = [...merged.values()].sort((a, b) => b.files - a.files);
  const total = all.reduce((s, l) => s + l.files, 0) || 1;
  return all.map((l) => ({ ...l, share: l.files / total }));
}

function topFolders(paths: string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const parts = p.split("/");
    const dir = parts.length > 2 ? parts.slice(0, 2).join("/") : parts.length > 1 ? parts[0]! : "(root)";
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 6);
}

export interface RepoOverviewProps {
  owner: string;
  repo: string;
  description: string | null;
  stars: number | null;
  defaultBranch: string | null;
  gitRef: string | null;
  commitSha: string | null;
  stats: SnapshotStats | null;
  githubUrl: string;
}

export function RepoOverview({ owner, repo, description, stars, defaultBranch, gitRef, commitSha, stats, githubUrl }: RepoOverviewProps) {
  const fullName = `${owner}/${repo}`;
  const base = `/${fullName}/blob/${gitRef ?? defaultBranch ?? "HEAD"}`;

  const about = (
    <aside className="rm-ov-about" aria-labelledby="rm-ov-about-title">
      <h2 id="rm-ov-about-title">About</h2>
      <p className={description ? "" : "rm-ov-dim"}>{description ?? "No description on GitHub."}</p>
      {stats && stats.frameworks.length > 0 && (
        <ul className="rm-ov-chips" aria-label="Frameworks">
          {stats.frameworks.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      <dl className="rm-ov-meta">
        {stars !== null && (
          <div>
            <dt>Stars</dt>
            <dd>{n(stars)}</dd>
          </div>
        )}
        {defaultBranch && (
          <div>
            <dt>Default branch</dt>
            <dd>
              <code>{defaultBranch}</code>
            </dd>
          </div>
        )}
        {commitSha && (
          <div>
            <dt>Mapped commit</dt>
            <dd>
              <code title={commitSha}>{commitSha.slice(0, 7)}</code>
            </dd>
          </div>
        )}
      </dl>
      <a className="rm-btn rm-btn-secondary rm-btn-sm rm-ov-gh" href={githubUrl} rel="noopener">
        View on GitHub
      </a>
    </aside>
  );

  if (!stats) {
    return (
      <div className="rm-ov">
        <div className="rm-ov-main">
          <div className="rm-ov-empty">
            <h2>No map yet</h2>
            <p>RepoMind hasn&apos;t finished mapping {fullName}. Open the Map tab to start it; it usually takes under a minute.</p>
            <OpenTabButton tab="map" className="rm-btn rm-btn-accent rm-btn-sm">
              Open the map
            </OpenTabButton>
          </div>
        </div>
        {about}
      </div>
    );
  }

  const langs = languageShares(stats.languages);
  const keyFiles = [...stats.hotspots.map((h) => h.path), ...stats.entryPointPaths];
  const maxFanIn = Math.max(1, ...stats.hotspots.map((h) => h.fanIn));
  const numbers: Array<[string, number, string?]> = [
    ["Files", stats.files],
    ["Source files", stats.sourceFiles],
    ["Lines of code", stats.loc],
    ["Imports", stats.edges],
    ["Packages", stats.packages],
    ["Cycles", stats.cycles, stats.cycles > 0 ? "warn" : "ok"],
    ["Entry points", stats.entryPoints],
  ];

  return (
    <div className="rm-ov">
      <div className="rm-ov-main">
        <section aria-labelledby="rm-ov-numbers">
          <h2 id="rm-ov-numbers" className="sr-only">
            {fullName} in numbers
          </h2>
          <dl className="rm-ov-stats">
            {numbers.map(([label, value, tone]) => (
              <div key={label} className={tone ? `rm-ov-stat rm-ov-${tone}` : "rm-ov-stat"}>
                <dt>{label}</dt>
                <dd>{n(value)}</dd>
              </div>
            ))}
          </dl>
          {stats.truncated && <p className="rm-ov-note">This repository hit an analysis limit, so the map is partial.</p>}
        </section>

        {langs.length > 0 && (
          <section className="rm-ov-card" aria-labelledby="rm-ov-langs">
            <h2 id="rm-ov-langs">Languages</h2>
            <div className="rm-ov-langbar" aria-hidden="true">
              {langs.map((l) => (
                <span key={l.label} style={{ width: `${l.share * 100}%`, background: l.color }} />
              ))}
            </div>
            <ul className="rm-ov-langs">
              {langs.map((l) => (
                <li key={l.label}>
                  <span className="rm-ov-dot" style={{ background: l.color }} aria-hidden="true" />
                  {l.label} <span className="rm-ov-dim">{(l.share * 100).toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="rm-ov-grid">
          {stats.entryPointPaths.length > 0 && (
            <section className="rm-ov-card" aria-labelledby="rm-ov-start">
              <h2 id="rm-ov-start">Start here</h2>
              <p className="rm-ov-sub">Where execution or routing begins.</p>
              <ul className="rm-ov-files">
                {stats.entryPointPaths.slice(0, 6).map((p) => (
                  <li key={p}>
                    <Link href={`${base}/${p}`}>
                      <code>{p}</code>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {stats.hotspots.length > 0 && (
            <section className="rm-ov-card" aria-labelledby="rm-ov-hot">
              <h2 id="rm-ov-hot">Most imported</h2>
              <p className="rm-ov-sub">Changing these touches the most files.</p>
              <ol className="rm-ov-files">
                {stats.hotspots.slice(0, 6).map((h) => (
                  <li key={h.path}>
                    <Link href={`${base}/${h.path}`}>
                      <code>{h.path}</code>
                    </Link>
                    <span className="rm-ov-bar" aria-hidden="true">
                      <span style={{ width: `${(h.fanIn / maxFanIn) * 100}%` }} />
                    </span>
                    <span className="rm-ov-dim">{n(h.fanIn)} importers</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {keyFiles.length > 0 && (
            <section className="rm-ov-card" aria-labelledby="rm-ov-folders">
              <h2 id="rm-ov-folders">Key folders</h2>
              <p className="rm-ov-sub">Where the entry points and hotspots live.</p>
              <ul className="rm-ov-files">
                {topFolders(keyFiles).map(([dir, count]) => (
                  <li key={dir}>
                    <code>{dir}</code> <span className="rm-ov-dim">{count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <p className="rm-ov-prose">
          {fullName} has {n(stats.files)} files ({n(stats.sourceFiles)} source files, {n(stats.loc)} lines) connected by {n(stats.edges)}{" "}
          imports, and uses {n(stats.packages)} external packages. RepoMind found {n(stats.cycles)} dependency{" "}
          {stats.cycles === 1 ? "cycle" : "cycles"} and {n(stats.entryPoints)} entry points, computed from the real import statements.
        </p>
      </div>
      {about}
    </div>
  );
}

"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diffGraphs, healthFlags, isEmptyGraphDiff, type GraphDiff, type HealthFlag, type RepoGraph } from "@repomind/core/graph";
import { toLayoutDiff } from "@repomind/layout";
import { Badge, Button, Skeleton, ToastProvider, useToast } from "@repomind/ui";
import type { HostAdapter } from "@repomind/viewer";
import { rawSourceUrl } from "@repomind/viewer/links";
import { track } from "@/lib/analytics";
import { compareCounts, compareReport, type ReportItem } from "@/lib/compare/report";
import type { CompareSide } from "@/lib/compare/server";
import { useSideGraph, type SideState } from "./useSideGraph";

/** The compare and pull request pages' client (RM-1204): both maps, their diff, a change list, and the map in diff mode. */

const Viewer = dynamic(() => import("@repomind/viewer").then((m) => m.Viewer), {
  ssr: false,
  loading: () => <Skeleton width="100%" height={420} />,
});

export interface CompareClientProps {
  owner: string;
  repo: string;
  kind: "compare" | "pull";
  title: ReactNode;
  badge?: string;
  note: string | null;
  base: CompareSide;
  head: CompareSide;
  /** The same comparison the other way round (compare only). */
  swapHref: string | null;
}

export function CompareClient(props: CompareClientProps) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CompareFlow {...props} />
      </ToastProvider>
    </QueryClientProvider>
  );
}

const ERRORS: Record<string, string> = {
  REPO_NOT_FOUND: "This repository doesn't exist on GitHub, or it isn't public.",
  REPO_PRIVATE: "This repository isn't public. RepoMind compares public repositories only.",
  REPO_BLOCKED: "This repository can't be mapped.",
  REF_NOT_FOUND: "GitHub doesn't know this branch, tag or commit.",
  INVALID_INPUT: "That isn't a branch, tag or commit name GitHub allows.",
  REPO_TOO_LARGE: "This version is too large to map online. Run npx repomind diff in a copy of the repository instead.",
  LANGUAGE_UNSUPPORTED: "This version has no JavaScript or TypeScript to map.",
  REPO_EMPTY: "This version has no files.",
  RATE_LIMITED: "Too many maps were asked for just now. Try again in a minute.",
  UPSTREAM_UNAVAILABLE: "GitHub or RepoMind didn't answer. Try again in a minute.",
};

function SideProgress({ name, side, state }: { name: string; side: CompareSide; state: SideState }) {
  const job = state.phase === "analyzing" ? state.job : null;
  const done = job?.progress?.total ? Math.round(((job.progress.done ?? 0) / job.progress.total) * 100) : null;
  const text =
    state.phase === "ready"
      ? "Mapped"
      : state.phase === "error"
        ? (ERRORS[state.code] ?? "This version couldn't be mapped.")
        : state.phase === "loading"
          ? "Looking it up…"
          : job?.status === "queued"
            ? `Waiting to be mapped${job.queuePosition ? ` (${job.queuePosition} ahead)` : ""}…`
            : `Mapping${job?.progress?.step ? `: ${job.progress.step}` : ""}…`;
  return (
    <li className="rm-cmp-side" data-phase={state.phase}>
      <span className="rm-cmp-side-name">{name}</span>
      <code className="rm-cmp-side-ref">{side.label}</code>
      <span className="rm-cmp-side-text">{text}</span>
      {state.phase === "analyzing" && <progress max={100} {...(done === null ? {} : { value: done })} aria-label={`${name} progress`} />}
    </li>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

const SECTION_LIMIT = 150;

function ChangeList({ sections, onShow }: { sections: ReturnType<typeof compareReport>; onShow: (item: ReportItem) => void }) {
  const [all, setAll] = useState<Record<string, boolean>>({});
  return (
    <nav className="rm-cmp-list" aria-label="Changes">
      {sections.map((s) => {
        const shown = all[s.id] ? s.items : s.items.slice(0, SECTION_LIMIT);
        return (
          <section key={s.id} aria-labelledby={`cmp-${s.id}`}>
            <h2 id={`cmp-${s.id}`}>
              {s.title} <span>{s.items.length.toLocaleString("en-US")}</span>
            </h2>
            <ul>
              {shown.map((item) => (
                <li key={item.id} data-tone={item.tone}>
                  {item.path ? (
                    <button type="button" onClick={() => onShow(item)} title="Show on the map">
                      <span className="rm-cmp-item">{item.text}</span>
                      {item.detail && <span className="rm-cmp-detail">{item.detail}</span>}
                    </button>
                  ) : (
                    <div>
                      <span className="rm-cmp-item">{item.text}</span>
                      {item.detail && <span className="rm-cmp-detail">{item.detail}</span>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {shown.length < s.items.length && (
              <button type="button" className="rm-cmp-more" onClick={() => setAll((a) => ({ ...a, [s.id]: true }))}>
                Show all {s.items.length.toLocaleString("en-US")}
              </button>
            )}
          </section>
        );
      })}
    </nav>
  );
}

function CompareFlow({ owner, repo, kind, title, badge, note, base, head, swapHref }: CompareClientProps) {
  const a = useSideGraph(owner, repo, base.ref);
  const b = useSideGraph(owner, repo, head.ref);
  const ready = a.phase === "ready" && b.phase === "ready" ? { base: a, head: b } : null;

  return (
    <div className="rm-cmp">
      <div className="rm-cmp-head">
        <div className="rm-cmp-titles">
          <h1>
            {title} {badge && <Badge tone="neutral">{badge}</Badge>}
          </h1>
          {note && <p className="rm-cmp-note">{note}</p>}
        </div>
        {ready && <Actions owner={owner} repo={repo} base={base} head={head} headSha={ready.head.sha} baseGraph={ready.base.graph} headGraph={ready.head.graph} swapHref={swapHref} />}
      </div>
      {ready ? (
        <Result owner={owner} repo={repo} kind={kind} base={base} head={head} baseGraph={ready.base.graph} headGraph={ready.head.graph} baseSha={ready.base.sha} headSha={ready.head.sha} isPrivate={ready.head.isPrivate} />
      ) : (
        <div className="rm-cmp-wait">
          <p role="status">{a.phase === "error" || b.phase === "error" ? "One side couldn't be mapped." : "Mapping both versions. Ones mapped before open at once."}</p>
          <ul>
            <SideProgress name="Base" side={base} state={a} />
            <SideProgress name={kind === "pull" ? "Pull request" : "Compare"} side={head} state={b} />
          </ul>
        </div>
      )}
    </div>
  );
}

/** diffGraphs and healthFlags are pure and fast (a 20,000-file diff in well under a second). */
function useComparison(baseGraph: RepoGraph, headGraph: RepoGraph): { diff: GraphDiff; flags: HealthFlag[] } {
  return useMemo(() => {
    const diff = diffGraphs(baseGraph, headGraph);
    let flags: HealthFlag[] = [];
    try {
      flags = healthFlags(baseGraph, headGraph, { diff });
    } catch {
      // A graph without the facts a check needs: the diff still stands.
    }
    return { diff, flags };
  }, [baseGraph, headGraph]);
}

function Actions({ owner, repo, base, head, headSha, baseGraph, headGraph, swapHref }: { owner: string; repo: string; base: CompareSide; head: CompareSide; headSha: string; baseGraph: RepoGraph; headGraph: RepoGraph; swapHref: string | null }) {
  const { diff, flags } = useComparison(baseGraph, headGraph);
  const toast = useToast();
  // Loaded ahead: the clipboard only accepts a write that follows the click without a wait.
  const [render, setRender] = useState<typeof import("@repomind/render") | null>(null);
  useEffect(() => {
    void import("@repomind/render").then(setRender);
  }, []);
  const copy = async () => {
    if (!render) return;
    const { renderDiffMarkdown } = render;
    const text = `${renderDiffMarkdown(headGraph, diff, flags, base.label)}\n\n[Explore on RepoMind](${location.origin}${location.pathname}?ref=md)`;
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied as Markdown. Paste it into a pull request or an issue.", "neutral");
    } catch {
      toast("The clipboard isn't available here.", "neutral");
    }
    track("map_action", { action: "compare_markdown" }, { repo: { owner, name: repo, isPrivate: false } });
  };
  return (
    <div className="rm-cmp-actions">
      <Button variant="secondary" size="sm" disabled={!render} onClick={() => void copy()}>
        Copy as Markdown
      </Button>
      {swapHref && (
        <Link className="rm-btn rm-btn-ghost rm-btn-sm" href={swapHref}>
          Swap sides
        </Link>
      )}
      <Link className="rm-btn rm-btn-ghost rm-btn-sm" href={`/${owner}/${repo}/commit/${headSha}`} title={`The full map of ${head.label}`}>
        Full map
      </Link>
    </div>
  );
}

function Result({
  owner,
  repo,
  kind,
  base,
  head,
  baseGraph,
  headGraph,
  baseSha,
  headSha,
  isPrivate,
}: {
  owner: string;
  repo: string;
  kind: "compare" | "pull";
  base: CompareSide;
  head: CompareSide;
  baseGraph: RepoGraph;
  headGraph: RepoGraph;
  baseSha: string;
  headSha: string;
  isPrivate: boolean;
}) {
  const { diff, flags } = useComparison(baseGraph, headGraph);
  const counts = useMemo(() => compareCounts(diff, flags), [diff, flags]);
  const sections = useMemo(() => compareReport(diff, flags), [diff, flags]);
  const layoutDiff = useMemo(() => toLayoutDiff(diff), [diff]);
  const empty = isEmptyGraphDiff(diff);
  const toast = useToast();
  const [reveal, setReveal] = useState<{ path: string; key: number } | null>(null);
  const keyRef = useRef(0);
  const show = useCallback((item: ReportItem) => {
    if (!item.path) return;
    setReveal({ path: item.path, key: ++keyRef.current });
    document.getElementById("cmp-map")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  useEffect(() => {
    track("map_action", { action: kind, problems: counts.problems, files: counts.filesAdded + counts.filesRemoved + counts.filesChanged }, { repo: { owner, name: repo, isPrivate } });
    // Once per comparison.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseSha, headSha]);

  const host: HostAdapter = useMemo(
    () => ({
      getSourceUrl: (p) => (isPrivate ? null : rawSourceUrl({ owner, repo, sha: headSha }, p)),
      notify: (message) => toast(message, "neutral"),
      elkWorker: () => new Worker(new URL("../elk.worker.ts", import.meta.url)),
      siteName: window.location.host,
    }),
    [owner, repo, headSha, isPrivate, toast],
  );

  const chips = [
    counts.problems ? { tone: "error", text: plural(counts.problems, "problem") } : null,
    counts.filesAdded ? { tone: "added", text: `${plural(counts.filesAdded, "file")} added` } : null,
    counts.filesRemoved ? { tone: "removed", text: `${plural(counts.filesRemoved, "file")} removed` } : null,
    counts.importsAdded || counts.importsRemoved ? { tone: "changed", text: `imports +${counts.importsAdded.toLocaleString("en-US")} −${counts.importsRemoved.toLocaleString("en-US")}` } : null,
    counts.packagesAdded || counts.packagesRemoved ? { tone: "changed", text: `packages +${counts.packagesAdded} −${counts.packagesRemoved}` } : null,
    counts.cyclesResolved ? { tone: "added", text: `${plural(counts.cyclesResolved, "cycle")} resolved` } : null,
  ].filter((c): c is { tone: string; text: string } => c !== null);

  if (baseSha === headSha) {
    return (
      <p className="rm-cmp-empty" role="status">
        <code>{base.label}</code> and <code>{head.label}</code> are the same commit, so there is nothing to compare.
      </p>
    );
  }
  return (
    <>
      <ul className="rm-cmp-chips" aria-label="Summary">
        {empty ? <li data-tone="info">No structural changes</li> : chips.map((c) => <li key={c.text} data-tone={c.tone}>{c.text}</li>)}
      </ul>
      {empty && (
        <p className="rm-cmp-empty" role="status">
          Files, imports and packages are the same in both. The code inside files may still differ: see the diff on GitHub.
        </p>
      )}
      <div className="rm-cmp-body">
        {!empty && <ChangeList sections={sections} onShow={show} />}
        <div id="cmp-map" className="rm-cmp-map" role="region" aria-label={`Map of ${head.label}, with the changes since ${base.label}`}>
          <Viewer graph={headGraph} repo={{ owner, repo, sha: headSha }} host={host} compare={layoutDiff} reveal={reveal} />
        </div>
      </div>
    </>
  );
}

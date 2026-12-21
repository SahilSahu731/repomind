"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RepoGraph } from "@repomind/core/graph";
import { Banner, Skeleton, ToastProvider, useToast } from "@repomind/ui";
import type { HostAdapter } from "@repomind/viewer";
import { rawSourceUrl } from "@repomind/viewer/links";
import { stateFromParams, stateToParams, type ViewerState, type ViewName } from "@repomind/viewer/state";
import { detectSource, track, type EventName } from "@/lib/analytics";
import { recordRecentMap } from "@/lib/recentMaps";
import type { RepoStatus } from "@/lib/apiV1/service";
import type { JobView, SnapshotView } from "@/lib/apiV1/views";
import type { MapStatus } from "@/lib/map/status";
import { AnalyzingCard, MapError } from "./MapStates";

/** The client half of the map page (RM-0604/0605/0606): ensure, progress, errors, and the viewer. */

const Viewer = dynamic(() => import("@repomind/viewer").then((m) => m.Viewer), {
  ssr: false,
  loading: () => <MapSkeleton />,
});

const POLL_MS = 1000;
const GIVE_UP_MS = 5 * 60 * 1000;
const API = "/-/api/v1";

class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryAfter: number | null,
  ) {
    super(message);
  }
  readonly at = Date.now();
}

async function api<T>(url: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch {
    throw new ApiError("UPSTREAM_UNAVAILABLE", "Network error", null);
  }
  const body = (await res.json().catch(() => null)) as { success: boolean; data?: T; error?: { code: string; message: string } } | null;
  if (!body?.success) {
    const retry = Number(res.headers.get("Retry-After"));
    throw new ApiError(body?.error?.code ?? "INTERNAL", body?.error?.message ?? res.statusText, Number.isFinite(retry) && retry > 0 ? retry : null);
  }
  return { status: res.status, data: body.data as T };
}

let popCount = 0;
function subscribePop(onChange: () => void) {
  const handler = () => {
    popCount++;
    onChange();
  };
  window.addEventListener("popstate", handler);
  return () => window.removeEventListener("popstate", handler);
}
const getPopCount = () => popCount;
const noopSubscribe = () => () => {};

function MapSkeleton() {
  return (
    <div className="rm-map-skeleton" role="status" aria-label="Loading the map">
      <Skeleton width="40%" height={24} />
      <Skeleton width="70%" height={180} />
      <Skeleton width="55%" height={120} />
    </div>
  );
}

export interface MapClientProps {
  owner: string;
  repo: string;
  gitRef: string;
  /** File or folder from a /blob/ or /tree/ URL. */
  path: string;
  isFile: boolean;
  initial: MapStatus;
  /** The view picked in the page's tab bar. */
  view?: ViewName;
  onViewChange?: (view: ViewName) => void;
}

export function MapClient(props: MapClientProps) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MapFlow {...props} />
      </ToastProvider>
    </QueryClientProvider>
  );
}

function MapFlow({ owner, repo, gitRef: ref, path, isFile, initial, view, onViewChange }: MapClientProps) {
  const qc = useQueryClient();
  const statusKey = useMemo(() => ["status", owner, repo, ref] as const, [owner, repo, ref]);
  const statusUrl = `${API}/repos/${owner}/${repo}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
  const [since] = useState(() => Date.now());

  const status = useQuery({
    queryKey: statusKey,
    queryFn: async () => (await api<RepoStatus>(statusUrl)).data,
    ...(initial.kind === "ok" ? { initialData: initial.status } : {}),
    enabled: initial.kind !== "error",
  });

  const ensure = useMutation({
    mutationFn: async () =>
      api<{ snapshot: SnapshotView; job: JobView | null }>(`${API}/repos/${owner}/${repo}/snapshots`, {
        method: "POST",
        body: JSON.stringify(ref ? { ref } : {}),
      }),
    onSuccess: ({ data }) => {
      if (data.snapshot.status === "ready") void qc.invalidateQueries({ queryKey: statusKey });
    },
  });

  const current = status.data?.snapshot ?? null;
  const latest = status.data?.latestReady ?? null;
  const needsAnalysis = status.isSuccess && current?.status !== "ready" && current?.status !== "failed";
  const jobFromStatus = status.data?.job ?? null;

  // Start (or join) the analysis once, when the current commit has no ready map.
  const started = useRef(false);
  useEffect(() => {
    if (!needsAnalysis || started.current || jobFromStatus) return;
    started.current = true;
    ensure.mutate();
  }, [needsAnalysis, jobFromStatus, ensure]);

  const jobId = ensure.data?.data.job?.id ?? jobFromStatus?.id ?? null;
  const [timedOut, setTimedOut] = useState(false);
  const job = useQuery({
    queryKey: ["job", jobId],
    queryFn: async () => (await api<JobView>(`${API}/jobs/${jobId}`)).data,
    enabled: jobId !== null && !timedOut,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "succeeded" || s === "failed" || s === "cancelled" ? false : POLL_MS;
    },
  });
  useEffect(() => {
    if (!jobId || timedOut) return;
    const t = setTimeout(() => setTimedOut(true), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [jobId, timedOut]);
  useEffect(() => {
    if (job.data?.status === "succeeded") void qc.invalidateQueries({ queryKey: statusKey });
  }, [job.data?.status, qc, statusKey]);

  const isPrivate = status.data?.repository.isPrivate ?? true;
  const emit = useCallback(
    (event: EventName, p: Record<string, unknown> = {}) => track(event, p, { repo: { owner, name: repo, isPrivate } }),
    [owner, repo, isPrivate],
  );

  const retry = () => {
    setTimedOut(false);
    started.current = false;
    ensure.reset();
    void qc.invalidateQueries({ queryKey: statusKey });
    void status.refetch();
  };

  // --- Errors ---------------------------------------------------------------------------
  const failure: { code: string; retryAt: number | null } | null = (() => {
    if (initial.kind === "error") return { code: initial.code, retryAt: null };
    const err = (status.error ?? ensure.error ?? job.error) as ApiError | null;
    if (err) return { code: err.code ?? "INTERNAL", retryAt: err.retryAfter ? err.at + err.retryAfter * 1000 : null };
    if (current?.status === "failed") return { code: current.error?.code ?? "ANALYSIS_FAILED", retryAt: null };
    if (job.data?.status === "failed") return { code: job.data.error?.code ?? "ANALYSIS_FAILED", retryAt: null };
    return null;
  })();

  const shown: SnapshotView | null = current?.status === "ready" ? current : latest;
  const updating = shown !== null && shown !== current && !failure;

  if (failure && !(shown && failure.code !== "RATE_LIMITED" && latest)) {
    return (
      <MapError
        code={failure.code}
        owner={owner}
        repo={repo}
        retryAt={failure.retryAt}
        onRetry={retry}
        onLanguageRequest={() => emit("language_requested", {})}
      />
    );
  }
  if (!status.data) return <MapSkeleton />;
  if (!shown) {
    return <AnalyzingCard fullName={status.data.repository.fullName} job={job.data ?? ensure.data?.data.job ?? jobFromStatus} since={since} timedOut={timedOut} onRetry={retry} />;
  }
  return (
    <>
      {updating && (
        <Banner tone="info">
          Showing an older map ({shown.commitSha.slice(0, 7)}). {failure ? "The update failed." : "Updating to the latest commit…"}
        </Banner>
      )}
      <GraphView
        key={shown.id}
        snapshot={shown}
        owner={owner}
        repo={repo}
        gitRef={ref}
        path={path}
        isFile={isFile}
        isPrivate={status.data.repository.isPrivate}
        emit={emit}
        {...(view ? { view } : {})}
        {...(onViewChange ? { onViewChange } : {})}
      />
    </>
  );
}

function GraphView({
  snapshot,
  owner,
  repo,
  gitRef: ref,
  path,
  isFile,
  isPrivate,
  emit,
  view,
  onViewChange,
}: {
  snapshot: SnapshotView;
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
  isFile: boolean;
  isPrivate: boolean;
  emit: (event: EventName, p?: Record<string, unknown>) => void;
  view?: ViewName;
  onViewChange?: (view: ViewName) => void;
}) {
  const toast = useToast();
  const router = useRouter();
  const graph = useQuery({
    queryKey: ["graph", snapshot.id],
    queryFn: async (): Promise<RepoGraph> => {
      if (!snapshot.graphUrl) throw new Error("This map has no graph file.");
      const res = await fetch(snapshot.graphUrl);
      if (!res.ok) throw new Error(`Couldn't download the map (${res.status}).`);
      return (await res.json()) as RepoGraph;
    },
    staleTime: Infinity,
  });

  // URL state: read on the client, re-read on back/forward (restoreKey counts popstate events).
  const restoreKey = useSyncExternalStore(subscribePop, getPopCount, () => 0);
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const initial = useMemo(() => {
    if (!isClient) return null;
    const params = new URLSearchParams(location.search);
    const s = stateFromParams(params);
    // Phones start in the outline (02 §10.3); the map is one tab away.
    if (!params.has("view") && window.matchMedia("(max-width: 767px)").matches) s.view = "outline";
    if (path && isFile && !s.focus) {
      s.focus = path;
      s.sel ??= path;
    } else if (path && !isFile && s.expand === null) s.expand = path.split("/").map((_, i, all) => all.slice(0, i + 1).join("/"));
    return s;
    // restoreKey: re-read the URL after back/forward.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClient, restoreKey, path, isFile]);

  useEffect(() => {
    if (!isPrivate) recordRecentMap(owner, repo);
    emit("map_action", { action: "open", source: detectSource(location.search, document.referrer) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onStateChange = useCallback((s: ViewerState, mode: "push" | "replace") => {
    const keep = new URLSearchParams(location.search);
    for (const k of ["focus", "depth", "expand", "sel", "path", "hide", "view", "dir"]) keep.delete(k);
    const next = stateToParams(s);
    keep.forEach((v, k) => next.set(k, v));
    const qs = next.toString();
    const url = `${location.pathname}${qs ? `?${qs}` : ""}`;
    if (url === location.pathname + location.search) return;
    if (mode === "push") history.pushState(null, "", url);
    else history.replaceState(null, "", url);
  }, []);

  const host: HostAdapter = useMemo(
    () => ({
      getSourceUrl: (p) => (isPrivate ? null : rawSourceUrl({ owner, repo, sha: snapshot.commitSha }, p)),
      analytics: (event, p) => emit(event as EventName, p),
      notify: (message) => toast(message, "neutral"),
      elkWorker: () => new Worker(new URL("./elk.worker.ts", import.meta.url)),
      siteName: window.location.host,
      // Embeds are for public repositories only.
      ...(isPrivate ? {} : { openEmbedBuilder: () => router.push(`/${owner}/${repo}/embed`) }),
      shareLinks: (search) => {
        const q = new URLSearchParams(search);
        q.set("ref", "share");
        const base = `${location.origin}/${owner}/${repo}`;
        return {
          link: `${base}${ref ? `/tree/${ref}` : ""}?${q.toString()}`,
          permalink: `${base}/commit/${snapshot.commitSha}?${q.toString()}`,
        };
      },
    }),
    [isPrivate, owner, repo, ref, snapshot.commitSha, emit, toast, router],
  );

  if (graph.isError) {
    return <MapError code="ANALYSIS_FAILED" owner={owner} repo={repo} onRetry={() => void graph.refetch()} />;
  }
  if (!graph.data || !initial) return <MapSkeleton />;
  return (
    <div className="rm-map-viewer">
      <Viewer
        graph={graph.data}
        repo={{ owner, repo, sha: snapshot.commitSha }}
        host={host}
        initial={initial}
        restoreKey={restoreKey}
        onStateChange={onStateChange}
        hideViewTabs={view !== undefined}
        {...(view ? { view } : {})}
        {...(onViewChange ? { onViewChange } : {})}
      />
    </div>
  );
}

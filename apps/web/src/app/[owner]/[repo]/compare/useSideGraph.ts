"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import type { RepoGraph } from "@repomind/core/graph";
import type { RepoStatus } from "@/lib/apiV1/service";
import type { JobView, SnapshotView } from "@/lib/apiV1/views";

/** One side of a comparison: its status, analysis when needed, then its graph (RM-1204). */

const API = "/-/api/v1";
const POLL_MS = 1500;

export type SideState =
  | { phase: "loading" }
  | { phase: "analyzing"; job: JobView | null }
  | { phase: "ready"; graph: RepoGraph; sha: string; isPrivate: boolean }
  | { phase: "error"; code: string };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch {
    throw Object.assign(new Error("Network error"), { code: "UPSTREAM_UNAVAILABLE" });
  }
  const body = (await res.json().catch(() => null)) as { success: boolean; data?: T; error?: { code: string; message: string } } | null;
  if (!body?.success) throw Object.assign(new Error(body?.error?.message ?? res.statusText), { code: body?.error?.code ?? "INTERNAL" });
  return body.data as T;
}

const codeOf = (e: unknown) => (e as { code?: string } | null)?.code ?? "INTERNAL";

export function useSideGraph(owner: string, repo: string, ref: string): SideState {
  const qc = useQueryClient();
  const key = useMemo(() => ["status", owner, repo, ref] as const, [owner, repo, ref]);
  const status = useQuery({
    queryKey: key,
    queryFn: () => api<RepoStatus>(`${API}/repos/${owner}/${repo}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`),
  });
  const snapshot: SnapshotView | null = status.data?.snapshot ?? null;
  const ready = snapshot?.status === "ready" ? snapshot : null;
  const needsAnalysis = status.isSuccess && !ready && snapshot?.status !== "failed";

  const ensure = useMutation({
    mutationFn: () => api<{ snapshot: SnapshotView; job: JobView | null }>(`${API}/repos/${owner}/${repo}/snapshots`, { method: "POST", body: JSON.stringify(ref ? { ref } : {}) }),
    onSuccess: (data) => {
      if (data.snapshot.status === "ready") void qc.invalidateQueries({ queryKey: key });
    },
  });
  const started = useRef(false);
  useEffect(() => {
    if (!needsAnalysis || started.current || status.data?.job) return;
    started.current = true;
    ensure.mutate();
  }, [needsAnalysis, status.data?.job, ensure]);

  const jobId = ensure.data?.job?.id ?? status.data?.job?.id ?? null;
  const job = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api<JobView>(`${API}/jobs/${jobId}`),
    enabled: jobId !== null && !ready,
    refetchInterval: (q) => (["succeeded", "failed", "cancelled"].includes(q.state.data?.status ?? "") ? false : POLL_MS),
  });
  useEffect(() => {
    if (job.data?.status === "succeeded") void qc.invalidateQueries({ queryKey: key });
  }, [job.data?.status, qc, key]);

  const graph = useQuery({
    queryKey: ["graph", ready?.id],
    enabled: ready !== null,
    staleTime: Infinity,
    queryFn: async () => {
      if (!ready?.graphUrl) throw Object.assign(new Error("no graph"), { code: "ANALYSIS_FAILED" });
      const res = await fetch(ready.graphUrl);
      if (!res.ok) throw Object.assign(new Error(String(res.status)), { code: "UPSTREAM_UNAVAILABLE" });
      return (await res.json()) as RepoGraph;
    },
  });

  if (status.isError) return { phase: "error", code: codeOf(status.error) };
  if (ensure.isError) return { phase: "error", code: codeOf(ensure.error) };
  if (snapshot?.status === "failed") return { phase: "error", code: snapshot.error?.code ?? "ANALYSIS_FAILED" };
  if (job.data?.status === "failed" || job.data?.status === "cancelled") return { phase: "error", code: job.data.error?.code ?? "ANALYSIS_FAILED" };
  if (graph.isError) return { phase: "error", code: codeOf(graph.error) };
  if (ready && graph.data) return { phase: "ready", graph: graph.data, sha: ready.commitSha, isPrivate: status.data?.repository.isPrivate ?? true };
  if (needsAnalysis || jobId) return { phase: "analyzing", job: job.data ?? ensure.data?.job ?? status.data?.job ?? null };
  return { phase: "loading" };
}

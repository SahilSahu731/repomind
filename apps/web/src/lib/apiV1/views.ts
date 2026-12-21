import type { Job, Snapshot } from "@repomind/db";

/** Response shapes (05 §9.3). Pure mappers from rows. */

export interface SnapshotView {
  id: string;
  status: Snapshot["status"];
  commitSha: string;
  engineCompat: number;
  stats: Snapshot["stats"];
  graphUrl: string | null;
  error: { code: string; message: string } | null;
  finishedAt: string | null;
}

export interface JobView {
  id: string;
  kind: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  queuePosition: number | null;
  progress: { step: string; done?: number; total?: number; startedAt: string } | null;
  error: { code: string; message: string } | null;
  snapshotId: string | null;
}

export function toSnapshotView(s: Snapshot, graphUrl: string | null): SnapshotView {
  return {
    id: s.id,
    status: s.status,
    commitSha: s.commitSha,
    engineCompat: s.engineCompat,
    stats: s.status === "ready" ? s.stats : null,
    graphUrl: s.status === "ready" ? graphUrl : null,
    error: s.status === "failed" && s.errorCode ? { code: s.errorCode, message: s.errorMessage ?? "" } : null,
    finishedAt: s.finishedAt?.toISOString() ?? null,
  };
}

export function toJobView(job: Job, queuePosition: number | null): JobView {
  const payload = job.payload as { snapshotId?: unknown };
  return {
    id: job.id,
    kind: job.kind,
    status: job.status as JobView["status"],
    queuePosition: job.status === "queued" ? queuePosition : null,
    progress: job.progress ? { ...job.progress } : null,
    error: job.status === "failed" && job.errorCode ? { code: job.errorCode, message: job.lastError ?? "" } : null,
    snapshotId: typeof payload.snapshotId === "string" ? payload.snapshotId : null,
  };
}

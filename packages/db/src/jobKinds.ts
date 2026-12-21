import { z } from "zod";
import type { JobKind } from "./schema/jobs";

/** Payloads, dedupe keys, and attempt limits per job kind (05 §6.2), and priorities (05 §6.3). */

export const PRIORITY = {
  INTERACTIVE: 100,
  PR_REVIEW: 80,
  PUSH: 60,
  EMBED_REFRESH: 40,
  FEATURED: 20,
  RECOMPUTE: 20,
  MAINTENANCE: 10,
} as const;

const uuid = z.uuid();
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const id = z.number().int().positive();

export const SNAPSHOT_REASONS = ["view", "api", "embed", "push", "pr", "featured", "recompute"] as const;
export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number];

export const jobPayloadSchemas = {
  snapshot: z.strictObject({
    repositoryId: uuid,
    snapshotId: uuid,
    commitSha: sha,
    reason: z.enum(SNAPSHOT_REASONS),
    installationId: id.optional(),
    requestedByUserId: uuid.optional(),
  }),
  pr_review: z.strictObject({ repositoryId: uuid, installationId: id, prNumber: id, headSha: sha, baseSha: sha }),
  repo_sync: z.strictObject({ repositoryId: uuid, installationId: id.optional() }),
  featured_refresh: z.strictObject({ week: z.string().regex(/^\d{4}-W\d{2}$/) }),
  cleanup: z.strictObject({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  installation_purge: z.strictObject({ installationId: id }),
  user_purge: z.strictObject({ userId: uuid }),
  digest: z.strictObject({ userId: uuid, periodKey: z.string().min(1).max(20) }),
} satisfies Record<JobKind, z.ZodType>;

export type JobPayload<K extends JobKind> = z.infer<(typeof jobPayloadSchemas)[K]>;

type KindSpec<K extends JobKind> = { dedupeKey: (p: JobPayload<K>) => string; maxAttempts: number };

export const JOB_KIND_SPECS: { [K in JobKind]: KindSpec<K> } = {
  snapshot: { dedupeKey: (p) => `snapshot:${p.snapshotId}`, maxAttempts: 3 },
  pr_review: { dedupeKey: (p) => `pr:${p.repositoryId}:${p.prNumber}:${p.headSha}`, maxAttempts: 3 },
  repo_sync: { dedupeKey: (p) => `sync:${p.repositoryId}`, maxAttempts: 3 },
  featured_refresh: { dedupeKey: (p) => `featured:${p.week}`, maxAttempts: 1 },
  cleanup: { dedupeKey: (p) => `cleanup:${p.day}`, maxAttempts: 1 },
  installation_purge: { dedupeKey: (p) => `ipurge:${p.installationId}`, maxAttempts: 5 },
  user_purge: { dedupeKey: (p) => `upurge:${p.userId}`, maxAttempts: 5 },
  digest: { dedupeKey: (p) => `digest:${p.userId}:${p.periodKey}`, maxAttempts: 3 },
};

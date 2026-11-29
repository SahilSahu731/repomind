import "server-only";

/** Job kinds handled by the Postgres queue (05 §6.2). Schema and queue land in S04. */
export const JOB_KINDS = ["snapshot", "pr_review", "featured_refresh", "cleanup", "digest"] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export function isJobKind(value: string): value is JobKind {
  return (JOB_KINDS as readonly string[]).includes(value);
}

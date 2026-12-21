import type { ErrorCode } from "@repomind/db";

/**
 * A job failure with a registry code (05 §9.4). `permanent` failures fail the job at once;
 * others are retried with backoff (or after `retryAfterMs`) until attempts run out.
 */
export class JobError extends Error {
  override readonly name = "JobError";
  readonly permanent: boolean;
  readonly retryAfterMs: number | undefined;
  constructor(readonly code: ErrorCode, message: string, options: { permanent?: boolean; retryAfterMs?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.permanent = options.permanent ?? false;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export const isJobError = (e: unknown): e is JobError => e instanceof JobError;

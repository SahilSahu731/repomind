import { GitHubError } from "@repomind/github/server";
import { JobError } from "../runtime/errors";

/** Normalizes anything a handler can throw into a JobError with the right retry behaviour. */
export function toJobError(error: unknown): JobError {
  if (error instanceof JobError) return error;
  if (error instanceof GitHubError) {
    switch (error.code) {
      case "REPO_NOT_FOUND":
      case "REF_NOT_FOUND":
        return new JobError(error.code, error.message, { permanent: true, cause: error });
      case "RATE_LIMITED":
        return new JobError("RATE_LIMITED", error.message, { ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}), cause: error });
      default:
        return new JobError("UPSTREAM_UNAVAILABLE", error.message, { cause: error });
    }
  }
  return new JobError("INTERNAL", error instanceof Error ? error.message : String(error), { cause: error });
}

/** Thrown when the job's lock disappeared mid-way; the snapshot belongs to whoever has it now. */
export class LockLostError extends JobError {
  constructor() {
    super("WORKER_LOST", "Lost the job's lock");
  }
}

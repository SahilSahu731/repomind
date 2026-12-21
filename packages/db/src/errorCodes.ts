/**
 * Error codes shared by the web app and the worker (05 §9.4). Routes and jobs never hard-code
 * status/message pairs; they use this registry. Messages are safe to show users.
 */
export const ERROR_CODES = {
  INVALID_INPUT: { status: 400, message: "Invalid input." },
  INVALID_REPO_URL: { status: 400, message: "That isn't a GitHub repository URL or owner/repo." },
  UNAUTHORIZED: { status: 401, message: "Sign in to continue." },
  FORBIDDEN: { status: 403, message: "You don't have access to this." },
  REPO_NOT_FOUND: { status: 404, message: "We couldn't find this repository on GitHub." },
  REF_NOT_FOUND: { status: 404, message: "That branch, tag, or commit doesn't exist." },
  NOT_FOUND: { status: 404, message: "Not found." },
  REPO_PRIVATE: { status: 403, message: "This repository is private. Install the RepoMind app to map it." },
  REPO_BLOCKED: { status: 451, message: "This repository can't be mapped." },
  REPO_EMPTY: { status: 422, message: "This repository has no files." },
  REPO_TOO_LARGE: { status: 422, message: "This repository is larger than our hosted limits." },
  LANGUAGE_UNSUPPORTED: { status: 422, message: "We didn't find any JavaScript or TypeScript to map." },
  CONFLICT: { status: 409, message: "That conflicts with something that already exists." },
  RATE_LIMITED: { status: 429, message: "Too many requests. Try again in a little while." },
  ANALYSIS_FAILED: { status: 500, message: "We couldn't map this repository." },
  ANALYSIS_TIMEOUT: { status: 504, message: "Mapping this repository took too long." },
  UPSTREAM_UNAVAILABLE: { status: 503, message: "GitHub or our storage is unavailable. Try again soon." },
  WEBHOOK_SIGNATURE_INVALID: { status: 401, message: "Invalid webhook signature." },
  WORKER_LOST: { status: 500, message: "The analysis was interrupted. Try again." },
  INTERNAL: { status: 500, message: "Something went wrong." },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CODES;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.hasOwn(ERROR_CODES, value);
}

/**
 * Snapshot failures that retrying won't fix. They are not retried for 7 days or until the engine
 * compat number changes (04 §3.2).
 */
export const PERMANENT_SNAPSHOT_ERRORS: ReadonlySet<ErrorCode> = new Set([
  "REPO_TOO_LARGE",
  "LANGUAGE_UNSUPPORTED",
  "REPO_EMPTY",
  "REPO_BLOCKED",
]);
export const PERMANENT_FAILURE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/** An error that carries a registry code; `message` must be safe to show users. */
export class CodedError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string = ERROR_CODES[code].message,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "CodedError";
  }
}

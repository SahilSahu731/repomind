import { NextResponse } from "next/server";
import { CodedError, ERROR_CODES, isErrorCode, type ErrorCode } from "@repomind/db";
import { GitHubError } from "@repomind/github/server";

/** The `/-/api/v1` envelope and error mapping (05 §9.1, §9.4). Routes never hard-code status pairs. */

export type Headers = Record<string, string>;

export function ok<T>(data: T, status = 200, headers: Headers = {}): NextResponse {
  return NextResponse.json({ success: true, data }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function apiError(code: ErrorCode, message?: string, headers: Headers = {}): NextResponse {
  const { status, message: fallback } = ERROR_CODES[code];
  return NextResponse.json(
    { success: false, error: { code, message: message ?? fallback } },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
  );
}

const GITHUB_CODES: Record<GitHubError["code"], ErrorCode> = {
  REPO_NOT_FOUND: "REPO_NOT_FOUND",
  REF_NOT_FOUND: "REF_NOT_FOUND",
  RATE_LIMITED: "UPSTREAM_UNAVAILABLE",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
  TIMEOUT: "UPSTREAM_UNAVAILABLE",
};

/** Map anything thrown to a safe error response. Unexpected errors are logged with a request id. */
export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof CodedError) return apiError(error.code, error.message);
  if (error instanceof GitHubError) return apiError(GITHUB_CODES[error.code]);
  const requestId = crypto.randomUUID();
  console.error(`[api ${requestId}]`, error);
  return apiError("INTERNAL", `Something went wrong (request ${requestId}).`);
}

/** Wraps a route handler so every throw becomes an envelope. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<NextResponse>) {
  return async (...args: A): Promise<NextResponse> => {
    try {
      return await fn(...args);
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}

export { CodedError, isErrorCode };

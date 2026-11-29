export const API_ERRORS = {
  INVALID_INPUT: { status: 400, message: "Invalid input" },
  INVALID_URL: { status: 400, message: "Invalid URL" },
  INVALID_SIGNATURE: { status: 400, message: "Invalid signature" },
  UNAUTHORIZED: { status: 401, message: "Authentication required" },
  RATE_LIMITED: { status: 429, message: "Too many requests" },
  REPO_NOT_FOUND: { status: 404, message: "Repository does not exist or is private" },
  BRANCH_NOT_FOUND: { status: 404, message: "Branch not found" },
  HEALTH_CHECK_FAILED: { status: 500, message: "Health check failed" },
  TIMEOUT: { status: 504, message: "Operation timed out" },
  INTERNAL: { status: 500, message: "Something went wrong" },
} as const;

export type ApiErrorCode = keyof typeof API_ERRORS;

export interface ApiErrorShape {
  code: ApiErrorCode;
  message: string;
  status: number;
}

export function getApiError(code: ApiErrorCode, message?: string): ApiErrorShape {
  const base = API_ERRORS[code];

  return {
    code,
    message: message ?? base.message,
    status: base.status,
  };
}

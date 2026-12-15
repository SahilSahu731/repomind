import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { env } from "@/lib/env";
import { limitGlobal } from "@/lib/ratelimit";
import { getCallbackPath } from "@/lib/authCallback";
import { decodeSegments } from "@repomind/github";
import { isInvalidMapPath } from "@/lib/map/paths";

const AUTH_PAGES = new Set(["/login"]);
/** Account pages (the app with the sidebar) need a session (RM-0703). Map pages never do. */
const PROTECTED_PREFIXES = ["/dashboard", "/settings"];

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** NextAuth's session cookies (plain and `__Secure-` on HTTPS). */
const SESSION_COOKIES = ["next-auth.session-token", "__Secure-next-auth.session-token"];

/** Signed-in people skip the landing page and go to their dashboard. */
export const SIGNED_IN_HOME = "/dashboard";

/** Where a signed-out visitor to a protected page goes: login, then back. */
export function loginRedirectPath(pathname: string, search: string): string {
  return `/login?callbackUrl=${encodeURIComponent(pathname + search)}`;
}
const NEXTAUTH_API_ACTIONS = [
  "/api/auth/callback",
  "/api/auth/csrf",
  "/api/auth/error",
  "/api/auth/providers",
  "/api/auth/session",
  "/api/auth/signin",
  "/api/auth/signout",
  "/api/auth/verify-request",
];

function isNextAuthApi(pathname: string): boolean {
  return NEXTAUTH_API_ACTIONS.some(
    (action) => pathname === action || pathname.startsWith(`${action}/`)
  );
}

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate");
  return response;
}

function clearLegacyAuthCookies(response: NextResponse): NextResponse {
  for (const name of [
    "next-auth.session-token",
    "__Secure-next-auth.session-token",
    "authjs.session-token",
    "__Secure-authjs.session-token",
  ]) {
    response.cookies.delete(name);
  }

  return response;
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Catch-all params arrive percent-encoded; a broken encoding is a bad request (05 §10.2 rule 6).
  if (decodeSegments(pathname.split("/")) === null) {
    return new NextResponse("Bad request: invalid URL encoding", { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  if (isInvalidMapPath(pathname)) {
    return NextResponse.rewrite(new URL("/_not-found", req.url), { status: 404 });
  }

  // OAuth callbacks, CSRF, and session refreshes must remain available even if
  // the distributed rate limiter is unavailable. NextAuth protects its own
  // state-changing requests with CSRF/state cookies.
  if (
    pathname.startsWith("/api/") &&
    pathname !== "/api/health" &&
    pathname !== "/api/github/webhook" &&
    // Bearer-authenticated worker calls, all from one IP.
    pathname !== "/api/internal/revalidate" &&
    !isNextAuthApi(pathname)
  ) {
    const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const identifier = req.headers.get("x-real-ip") ?? forwardedFor ?? "unknown-client";

    try {
      const allowed = await limitGlobal(`ip:${identifier}`);
      if (!allowed) {
        return NextResponse.json(
          { success: false, error: { code: "RATE_LIMITED", message: "Too many requests" } },
          { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } }
        );
      }
    } catch {
      return NextResponse.json(
        { success: false, error: { code: "RATE_LIMIT_UNAVAILABLE", message: "Request protection is temporarily unavailable" } },
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } }
      );
    }
  }

  // The landing page is for visitors; signed-in people land on their dashboard. Only decode the
  // session when a session cookie is present, so anonymous traffic pays nothing.
  if (pathname === "/" && SESSION_COOKIES.some((name) => req.cookies.has(name))) {
    const token = await getToken({ req, secret: env.NEXTAUTH_SECRET });
    if (token?.id && token.githubUserId) {
      return noStore(NextResponse.redirect(new URL(SIGNED_IN_HOME, req.url)));
    }
    return NextResponse.next();
  }

  if (isProtectedPath(pathname)) {
    const token = await getToken({ req, secret: env.NEXTAUTH_SECRET });
    if (!token?.id || !token.githubUserId) {
      const response = noStore(NextResponse.redirect(new URL(loginRedirectPath(pathname, req.nextUrl.search), req.url)));
      return token ? clearLegacyAuthCookies(response) : response;
    }
    return noStore(NextResponse.next());
  }

  if (AUTH_PAGES.has(pathname)) {
    const siteOrigin = new URL(env.NEXTAUTH_URL).origin;
    const token = await getToken({
      req,
      secret: env.NEXTAUTH_SECRET,
    });
    const isAuthenticated = Boolean(token?.id && token?.githubUserId);
    const hasLegacySession = Boolean(token && !isAuthenticated);

    if (isAuthenticated) {
      const destination = getCallbackPath(req.nextUrl.searchParams.get("callbackUrl"), siteOrigin);
      return noStore(NextResponse.redirect(new URL(destination, siteOrigin)));
    }

    const response = noStore(NextResponse.next());
    return hasLegacySession ? clearLegacyAuthCookies(response) : response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

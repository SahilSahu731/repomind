import "server-only";
import { clearUserTokens, getUserTokens, saveUserTokens, type Executor } from "@repomind/db";
import { env } from "@/lib/env";
import { decryptServerSecret, encryptServerSecret } from "@/lib/secretBox";

/**
 * GitHub user tokens, encrypted at rest (07 T13–T14, RM-0701). GitHub App user tokens expire after
 * 8 hours; they are refreshed on use. Tokens never go into the session JWT.
 */

export const ACCESS_PURPOSE = "github-user-access-token";
export const REFRESH_PURPOSE = "github-user-refresh-token";
/** Refresh this long before the access token expires. */
const EARLY_REFRESH_S = 5 * 60;

export interface PlainTokens {
  accessToken: string;
  /** Unix seconds; null for tokens that don't expire. */
  expiresAt: number | null;
  refreshToken: string | null;
  refreshTokenExpiresAt: number | null;
}

const date = (s: number | null) => (s === null ? null : new Date(s * 1000));

export async function storeTokens(db: Executor, userId: string, t: PlainTokens): Promise<void> {
  await saveUserTokens(db, userId, {
    accessTokenCiphertext: encryptServerSecret(t.accessToken, ACCESS_PURPOSE),
    accessTokenExpiresAt: date(t.expiresAt),
    refreshTokenCiphertext: t.refreshToken ? encryptServerSecret(t.refreshToken, REFRESH_PURPOSE) : null,
    refreshTokenExpiresAt: date(t.refreshTokenExpiresAt),
  });
}

export type RefreshFn = (refreshToken: string) => Promise<PlainTokens>;

/** Exchanges a refresh token at GitHub. GitHub rotates refresh tokens on every use. */
export const refreshAtGitHub: RefreshFn = async (refreshToken) => {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "RepoMind" },
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const p = (await res.json()) as { access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number; error?: string };
  if (!res.ok || !p.access_token) throw new Error(`GitHub token refresh failed: ${p.error ?? res.status}`);
  const now = Math.floor(Date.now() / 1000);
  return {
    accessToken: p.access_token,
    expiresAt: typeof p.expires_in === "number" ? now + p.expires_in : null,
    refreshToken: p.refresh_token ?? null,
    refreshTokenExpiresAt: typeof p.refresh_token_expires_in === "number" ? now + p.refresh_token_expires_in : null,
  };
};

/**
 * A usable access token for the user, refreshing it when it is about to expire. Null when the
 * user has no token or it can't be refreshed (they need to sign in again).
 */
export async function getValidUserAccessToken(db: Executor, userId: string, refresh: RefreshFn = refreshAtGitHub, nowMs = Date.now()): Promise<string | null> {
  const row = await getUserTokens(db, userId);
  if (!row) return null;
  const now = Math.floor(nowMs / 1000);
  const expiresAt = row.accessTokenExpiresAt ? Math.floor(row.accessTokenExpiresAt.getTime() / 1000) : null;
  if (expiresAt === null || expiresAt - EARLY_REFRESH_S > now) return decryptServerSecret(row.accessTokenCiphertext, ACCESS_PURPOSE);

  const refreshExpired = row.refreshTokenExpiresAt !== null && row.refreshTokenExpiresAt.getTime() <= nowMs;
  if (!row.refreshTokenCiphertext || refreshExpired) {
    await clearUserTokens(db, userId);
    return null;
  }
  try {
    const next = await refresh(decryptServerSecret(row.refreshTokenCiphertext, REFRESH_PURPOSE));
    await storeTokens(db, userId, next);
    return next.accessToken;
  } catch {
    // Two requests may refresh at once; GitHub rotates refresh tokens, so the loser fails here
    // while the winner has already stored a new pair. Don't clear anything.
    return null;
  }
}

import { beforeEach, describe, expect, it, vi } from "vitest";

/** RM-0701: tokens are encrypted at rest and refreshed after the 8-hour expiry. */

vi.mock("@/lib/env", () => ({
  env: { NODE_ENV: "test", NEXTAUTH_SECRET: "x".repeat(40), SERVER_ENCRYPTION_KEY: "k".repeat(40), GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" },
}));

type Row = { accessTokenCiphertext: string; accessTokenExpiresAt: Date | null; refreshTokenCiphertext: string | null; refreshTokenExpiresAt: Date | null };
const rows = new Map<string, Row>();
vi.mock("@repomind/db", () => ({
  saveUserTokens: async (_db: unknown, id: string, t: Row) => void rows.set(id, t),
  getUserTokens: async (_db: unknown, id: string) => rows.get(id) ?? null,
  clearUserTokens: async (_db: unknown, id: string) => void rows.delete(id),
}));

const { getValidUserAccessToken, storeTokens } = await import("./tokens");
const db = {} as never;
const NOW = Date.UTC(2026, 0, 1) / 1000;

describe("GitHub user tokens", () => {
  beforeEach(() => rows.clear());

  it("stores ciphertext, never the token", async () => {
    await storeTokens(db, "u1", { accessToken: "ghu_secret", expiresAt: null, refreshToken: "ghr_secret", refreshTokenExpiresAt: null });
    const row = rows.get("u1")!;
    expect(row.accessTokenCiphertext).not.toContain("ghu_secret");
    expect(row.refreshTokenCiphertext).not.toContain("ghr_secret");
    expect(await getValidUserAccessToken(db, "u1")).toBe("ghu_secret");
  });

  it("refreshes an expired token and stores the rotated pair", async () => {
    await storeTokens(db, "u2", { accessToken: "old", expiresAt: NOW + 60, refreshToken: "r1", refreshTokenExpiresAt: NOW + 86_400 });
    const refresh = vi.fn(async (r: string) => ({ accessToken: `new-from-${r}`, expiresAt: NOW + 8 * 3600, refreshToken: "r2", refreshTokenExpiresAt: NOW + 86_400 }));
    expect(await getValidUserAccessToken(db, "u2", refresh, NOW * 1000)).toBe("new-from-r1");
    expect(refresh).toHaveBeenCalledWith("r1");
    expect(await getValidUserAccessToken(db, "u2", refresh, NOW * 1000)).toBe("new-from-r1");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("clears tokens when the refresh token has expired", async () => {
    await storeTokens(db, "u3", { accessToken: "old", expiresAt: NOW - 10, refreshToken: "r", refreshTokenExpiresAt: NOW - 1 });
    expect(await getValidUserAccessToken(db, "u3", vi.fn(), NOW * 1000)).toBeNull();
    expect(rows.has("u3")).toBe(false);
  });

  it("keeps stored tokens when a concurrent refresh loses the race", async () => {
    await storeTokens(db, "u4", { accessToken: "old", expiresAt: NOW - 10, refreshToken: "r", refreshTokenExpiresAt: null });
    const refresh = vi.fn(async () => {
      throw new Error("bad_refresh_token");
    });
    expect(await getValidUserAccessToken(db, "u4", refresh, NOW * 1000)).toBeNull();
    expect(rows.has("u4")).toBe(true);
  });
});

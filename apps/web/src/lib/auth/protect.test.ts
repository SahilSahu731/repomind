import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { NEXTAUTH_URL: "http://localhost:3000", NEXTAUTH_SECRET: "x".repeat(40) } }));
vi.mock("@/lib/ratelimit", () => ({ limitGlobal: async () => true }));

const { isProtectedPath, loginRedirectPath, proxy } = await import("@/proxy");
const { NextRequest } = await import("next/server");
const { encode } = await import("next-auth/jwt");

const SECRET = "x".repeat(40);
async function withSession(url: string, claims: Record<string, unknown>) {
  const token = await encode({ token: claims, secret: SECRET });
  return new NextRequest(url, { headers: { cookie: `next-auth.session-token=${token}` } });
}

/** RM-0703: account pages redirect when signed out; map pages never do. */
describe("route protection", () => {
  it("protects account pages only", () => {
    expect(isProtectedPath("/dashboard")).toBe(true);
    expect(isProtectedPath("/settings/profile")).toBe(true);
    expect(isProtectedPath("/honojs/hono")).toBe(false);
    expect(isProtectedPath("/dashboardx/repo")).toBe(false);
  });

  it("sends signed-out visitors to login and back", async () => {
    const res = await proxy(new NextRequest("http://localhost:3000/settings?tab=danger"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`http://localhost:3000${loginRedirectPath("/settings", "?tab=danger")}`);
  });

  it("never redirects map pages", async () => {
    for (const path of ["/honojs/hono", "/honojs/hono/blob/main/src/index.ts", "/vercel/next.js/tree/canary/packages"]) {
      const res = await proxy(new NextRequest(`http://localhost:3000${path}`));
      expect(res.headers.get("location")).toBeNull();
      expect(res.status).toBe(200);
    }
  });

  it("sends signed-in people from the landing page to their dashboard", async () => {
    const res = await proxy(await withSession("http://localhost:3000/", { id: "u1", githubUserId: 42 }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("shows the landing page to visitors and to stale sessions", async () => {
    expect((await proxy(new NextRequest("http://localhost:3000/"))).headers.get("location")).toBeNull();
    const stale = await proxy(await withSession("http://localhost:3000/", { name: "legacy" }));
    expect(stale.headers.get("location")).toBeNull();
  });
});

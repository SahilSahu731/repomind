import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidateTag = vi.fn();
vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@/lib/env", () => ({ env: { INTERNAL_API_SECRET: "s".repeat(40) } }));

const { POST } = await import("./route");
const call = (body: unknown, auth = `Bearer ${"s".repeat(40)}`) =>
  POST(new Request("http://localhost/api/internal/revalidate", { method: "POST", headers: { authorization: auth }, body: JSON.stringify(body) }));

describe("POST /api/internal/revalidate", () => {
  beforeEach(() => revalidateTag.mockClear());

  it("revalidates the repository's tags immediately", async () => {
    const id = "0b3f6a6e-8b1d-4c5e-9a57-0d5e2b9c1a11";
    const res = await call({ repositoryId: id, owner: "Acme", name: "Widgets" });
    expect(res.status).toBe(200);
    expect(revalidateTag.mock.calls).toEqual([
      [`repo:${id}`, { expire: 0 }],
      ["repo:acme/widgets", { expire: 0 }],
    ]);
  });

  it("also refreshes explore and the sitemap for a featured repository", async () => {
    const id = "0b3f6a6e-8b1d-4c5e-9a57-0d5e2b9c1a11";
    expect((await call({ repositoryId: id, featured: true })).status).toBe(200);
    expect(revalidateTag.mock.calls).toEqual([
      [`repo:${id}`, { expire: 0 }],
      ["explore", { expire: 0 }],
    ]);
    revalidateTag.mockClear();
    await call({ repositoryId: id, featured: false });
    expect(revalidateTag.mock.calls).toEqual([[`repo:${id}`, { expire: 0 }]]);
  });

  it("rejects a wrong or missing secret", async () => {
    expect((await call({ repositoryId: "x" }, "Bearer nope")).status).toBe(401);
    expect((await call({ repositoryId: "x" }, "")).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("rejects malformed bodies", async () => {
    expect((await call({ repositoryId: "not-a-uuid" })).status).toBe(400);
    expect((await call({ repositoryId: "0b3f6a6e-8b1d-4c5e-9a57-0d5e2b9c1a11", extra: 1 })).status).toBe(400);
  });
});

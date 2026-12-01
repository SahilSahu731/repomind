import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { startHealthServer, type Liveness } from "./liveness";
import { isoWeek } from "./scheduler";

/** RM-0501: the container health check follows the database heartbeat. */

describe("health server", () => {
  const serve = async (last: number | null) => {
    const liveness: Liveness = { lastBeatAt: () => last, stop: async () => undefined };
    const server = await startHealthServer({ host: "127.0.0.1", port: 0, workerId: "w1", version: "v1", liveness, runningJobs: () => 1 });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { url, close: () => new Promise((r) => server.close(r)) };
  };

  it("is healthy while the heartbeat is fresh", async () => {
    const s = await serve(Date.now() - 5_000);
    const res = await fetch(`${s.url}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, workerId: "w1", version: "v1", runningJobs: 1 });
    expect((await fetch(`${s.url}/other`)).status).toBe(404);
    await s.close();
  });

  it("is unhealthy before the first heartbeat and when it goes stale", async () => {
    for (const last of [null, Date.now() - 61_000]) {
      const s = await serve(last);
      expect((await fetch(`${s.url}/healthz`)).status).toBe(503);
      await s.close();
    }
  });
});

describe("isoWeek", () => {
  it("numbers weeks the ISO way, across year boundaries", () => {
    expect(isoWeek(new Date("2026-12-01T00:00:00Z"))).toBe("2026-W49");
    expect(isoWeek(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53");
    expect(isoWeek(new Date("2025-12-29T00:00:00Z"))).toBe("2026-W01");
  });
});

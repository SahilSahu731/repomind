import { describe, expect, it } from "vitest";
import { dbRecentlyDown, isConnectionError, noteDbError } from "./dbOutage";

describe("database outage breaker", () => {
  it("recognises connection failures anywhere in the cause chain", () => {
    expect(isConnectionError({ code: "CONNECT_TIMEOUT" })).toBe(true);
    expect(isConnectionError(new Error("query failed", { cause: { code: "ECONNREFUSED" } }))).toBe(true);
    expect(isConnectionError(new Error("syntax error"))).toBe(false);
  });

  it("reports the database as down for 15 s after a connection failure, then recovers", () => {
    const t = 1_000_000;
    noteDbError(new Error("syntax error"), t);
    expect(dbRecentlyDown(t + 1)).toBe(false);
    noteDbError({ code: "CONNECT_TIMEOUT" }, t);
    expect(dbRecentlyDown(t + 1)).toBe(true);
    expect(dbRecentlyDown(t + 14_999)).toBe(true);
    expect(dbRecentlyDown(t + 15_000)).toBe(false);
  });
});

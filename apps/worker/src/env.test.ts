import { describe, expect, it } from "vitest";
import { parseWorkerEnv } from "./env";

describe("worker env", () => {
  it("applies defaults", () => {
    const env = parseWorkerEnv({ WORKER_ID: "w1" });
    expect(env).toMatchObject({
      WORKER_ID: "w1",
      WORKER_CONCURRENCY: 2,
      WORK_DIR: "/tmp/repomind",
      ANALYSIS_ENABLED: true,
    });
  });
  it("treats empty values as unset", () => {
    expect(parseWorkerEnv({ WORKER_CONCURRENCY: "" }).WORKER_CONCURRENCY).toBe(2);
  });
  it("rejects invalid values", () => {
    expect(() => parseWorkerEnv({ WORKER_CONCURRENCY: "0" })).toThrow(/WORKER_CONCURRENCY/);
    expect(() => parseWorkerEnv({ ANALYSIS_ENABLED: "yes" })).toThrow(/ANALYSIS_ENABLED/);
  });
});

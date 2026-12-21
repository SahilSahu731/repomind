import { describe, expect, it } from "vitest";

const db = await import("./index");

describe("@repomind/db smoke", () => {
  it("recognizes job kinds", () => {
    expect(db.isJobKind("snapshot")).toBe(true);
    expect(db.isJobKind("repo_sync")).toBe(true);
    expect(db.isJobKind("analyze-with-ai")).toBe(false);
  });

  it("has a payload schema and spec for every job kind", () => {
    for (const kind of db.JOB_KINDS) {
      expect(db.jobPayloadSchemas[kind]).toBeDefined();
      expect(db.JOB_KIND_SPECS[kind]).toBeDefined();
    }
  });

  it("validates snapshot payloads strictly", () => {
    const ok = db.jobPayloadSchemas.snapshot.safeParse({
      repositoryId: "00000000-0000-4000-8000-000000000000",
      snapshotId: "00000000-0000-4000-8000-000000000001",
      commitSha: "a".repeat(40),
      reason: "view",
    });
    expect(ok.success).toBe(true);
    const extra = db.jobPayloadSchemas.snapshot.safeParse({ ...ok.data, nope: 1 });
    expect(extra.success).toBe(false);
  });

  it("caches full SHAs forever, tags for an hour, branches for five minutes", () => {
    expect(db.refTtlMs("a".repeat(40))).toBe(Number.POSITIVE_INFINITY);
    expect(db.refTtlMs("refs/tags/v1")).toBe(db.REF_TTL_TAG_MS);
    expect(db.refTtlMs("main")).toBe(db.REF_TTL_BRANCH_MS);
  });

  it("treats only the documented errors as permanent", () => {
    expect(db.PERMANENT_SNAPSHOT_ERRORS.has("REPO_TOO_LARGE")).toBe(true);
    expect(db.PERMANENT_SNAPSHOT_ERRORS.has("WORKER_LOST")).toBe(false);
  });
});

import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateGraph } from "@repomind/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAnalyzer } from "./run";

/** RM-0505: the child is killed on time, OOM is reported, the env has no secrets, progress is ordered. */

const child = (name: string) => fileURLToPath(new URL(`../../test/children/${name}`, import.meta.url));
const realChild = fileURLToPath(new URL("./child.ts", import.meta.url));
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "repomind-analyzer-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});
const base = () => ({ root: dir, graphPath: join(dir, "graph.json"), limits: {}, source: {}, timeoutMs: 20_000, memoryMb: 256 });

describe("runAnalyzer", () => {
  it("kills a hanging child on time", async () => {
    const t0 = Date.now();
    await expect(runAnalyzer({ ...base(), childPath: child("hang.mjs"), timeoutMs: 300 })).rejects.toMatchObject({ code: "ANALYSIS_TIMEOUT" });
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("reports a child that runs out of memory as ANALYSIS_FAILED", async () => {
    await expect(runAnalyzer({ ...base(), childPath: child("oom.mjs"), memoryMb: 32 })).rejects.toMatchObject({
      code: "ANALYSIS_FAILED",
      message: expect.stringMatching(/memory|exited/),
    });
  }, 30_000);

  it("gives the child no secrets", async () => {
    process.env.DATABASE_DIRECT_URL = "postgres://secret";
    process.env.GITHUB_APP_PRIVATE_KEY = "-----BEGIN secret";
    try {
      const error = (await runAnalyzer({ ...base(), childPath: child("env.mjs") }).catch((e: unknown) => e)) as Error;
      const env = JSON.parse(error.message) as Record<string, string>;
      expect(Object.keys(env).filter((k) => !["NODE_ENV", "TZ", "LANG"].includes(k) && !k.startsWith("NODE_") && k !== "VITEST")).toEqual([]);
      expect(error.message).not.toContain("secret");
    } finally {
      delete process.env.DATABASE_DIRECT_URL;
      delete process.env.GITHUB_APP_PRIVATE_KEY;
    }
  });

  it("relays progress in order", async () => {
    const seen: number[] = [];
    const r = await runAnalyzer({ ...base(), childPath: child("progress.mjs"), onProgress: (p) => seen.push(p.done) });
    expect(r.type).toBe("result");
    expect(seen).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("analyzes a real folder with the engine, writing a valid graph to disk", async () => {
    const root = join(dir, "repo");
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "x", main: "src/index.ts" }));
    await writeFile(join(root, "src/index.ts"), 'import { a } from "./a";\nexport default a;\n');
    await writeFile(join(root, "src/a.ts"), "export const a = 1;\n");
    const steps: string[] = [];
    const r = await runAnalyzer({
      ...base(),
      root,
      childPath: realChild,
      execArgv: ["--import", "tsx"],
      memoryMb: 512,
      source: { owner: "acme", repo: "x", commitSha: "a".repeat(40) },
      onProgress: (p) => steps.push(p.step),
    });
    expect(r.summary).toMatchObject({ sourceFiles: 2, edges: 1 });
    const graph = validateGraph(JSON.parse(await readFile(r.graphPath, "utf8")));
    expect(graph.source).toMatchObject({ kind: "github", owner: "acme", commitSha: "a".repeat(40) });
    expect(steps[0]).toBe("discovering");
  }, 30_000);

  it("maps a folder without JS/TS to LANGUAGE_UNSUPPORTED and an empty one to REPO_EMPTY", async () => {
    const py = join(dir, "py");
    await mkdir(py, { recursive: true });
    await writeFile(join(py, "main.go"), "package main\n");
    await expect(runAnalyzer({ ...base(), root: py, childPath: realChild, execArgv: ["--import", "tsx"], memoryMb: 512 })).rejects.toMatchObject({
      code: "LANGUAGE_UNSUPPORTED",
      permanent: true,
    });
    const empty = join(dir, "empty");
    await mkdir(empty, { recursive: true });
    await expect(runAnalyzer({ ...base(), root: empty, childPath: realChild, execArgv: ["--import", "tsx"], memoryMb: 512 })).rejects.toMatchObject({
      code: "REPO_EMPTY",
    });
  }, 30_000);
});

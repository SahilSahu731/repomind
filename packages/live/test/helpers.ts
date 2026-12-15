import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const BASE: Record<string, string | object> = {
  "package.json": { name: "demo", main: "src/index.ts" },
  "src/index.ts": 'import { a } from "./a";\nexport const x = a;\n',
  "src/a.ts": 'import { b } from "./lib/b";\nexport const a = b;\n',
  "src/lib/b.ts": "export const b = 1;\n",
};

/** A temporary repository; removed by the returned cleanup. */
export function makeRepo(files: Record<string, string | object> = BASE): {
  root: string;
  cleanup: () => void;
} {
  const root = mkdtempSync(path.join(tmpdir(), "repomind-live-"));
  for (const [rel, content] of Object.entries(files)) write(root, rel, content);
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export function write(root: string, rel: string, content: string | object): void {
  const full = path.join(root, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
}

/** Resolves once `check` returns a value, polling every 20 ms. */
export async function until<T>(check: () => T | undefined | false, timeoutMs = 10_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 20));
  }
}

export const FIXED_NOW = () => new Date("2026-12-07T10:00:00.000Z");

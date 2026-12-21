import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

/** A tiny graph-shaped object; the store only checks the envelope. */
export const GRAPH = {
  format: "repomind-graph",
  version: 1,
  engine: { name: "@repomind/core", version: "0.0.0", compat: 2 },
  files: [{ path: "index.ts" }],
};

export function gz(value: unknown = GRAPH): { gz: Buffer; sha256: string } {
  const bytes = gzipSync(Buffer.from(JSON.stringify(value)), { level: 9 });
  return { gz: bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export const SHA = "a".repeat(40);
export const KEY = `g/2/123/${SHA}.json`;

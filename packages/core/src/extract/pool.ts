import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { extractFile, type ExtractOptions, type Extracted } from "./extractJs";
import type { ParseRequest, ParseResponse } from "./parseWorker";

export interface ParseJob {
  index: number;
  abs: string;
  rel: string;
}

const BATCH_SIZE = 64;

/**
 * Starts a parse worker: the built `parseWorker.js` next to this module in
 * dist/, or — when running from TypeScript source (tests, dev scripts) — the
 * `.ts` worker loaded through tsx's ESM hooks.
 */
function startWorker(): Worker {
  const self = import.meta.url;
  if (!self.endsWith(".ts")) return new Worker(new URL("./parseWorker.js", self));
  const require = createRequire(self);
  const tsxPackage = require.resolve("tsx/package.json");
  const exports = (require(tsxPackage) as { exports: Record<string, { import: { default: string } }> })
    .exports;
  const tsx = pathToFileURL(path.join(path.dirname(tsxPackage), exports["./esm/api"]!.import.default)).href;
  const entry = new URL("./parseWorker.ts", self).href;
  const code = `import { register } from ${JSON.stringify(tsx)};\nregister();\nawait import(${JSON.stringify(entry)});\n`;
  return new Worker(new URL(`data:text/javascript,${encodeURIComponent(code)}`));
}

/**
 * Parses files on a pool of worker threads. With concurrency 1 (or very few
 * files) it parses on the calling thread. Results are placed by index, so the
 * output never depends on which worker finishes first.
 */
export async function parseAll(
  jobs: readonly ParseJob[],
  options: ExtractOptions & {
    concurrency: number;
    signal?: AbortSignal;
    onProgress?: (done: number) => void;
  },
): Promise<Extracted[]> {
  const results: Extracted[] = new Array(jobs.length);
  const extractOptions: ExtractOptions = {
    maxParseBytes: options.maxParseBytes,
    maxImportsPerFile: options.maxImportsPerFile,
  };
  const workers = Math.max(
    1,
    Math.min(Math.floor(options.concurrency) || 1, Math.ceil(jobs.length / BATCH_SIZE)),
  );
  if (workers <= 1) {
    for (let i = 0; i < jobs.length; i++) {
      if (i % 256 === 0) {
        options.signal?.throwIfAborted();
        options.onProgress?.(i);
      }
      results[i] = extractFile(jobs[i]!.abs, jobs[i]!.rel, extractOptions);
    }
    options.onProgress?.(jobs.length);
    return results;
  }

  const positions = new Map<number, number>(jobs.map((j, i) => [j.index, i]));
  const batches: ParseJob[][] = [];
  for (let i = 0; i < jobs.length; i += BATCH_SIZE) batches.push(jobs.slice(i, i + BATCH_SIZE));
  const pool = Array.from({ length: workers }, startWorker);
  let nextBatch = 0;
  let done = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      let active = 0;
      const onAbort = (): void => reject(options.signal!.reason ?? new Error("Aborted"));
      options.signal?.addEventListener("abort", onAbort, { once: true });
      const feed = (worker: Worker): void => {
        if (options.signal?.aborted) return;
        if (nextBatch >= batches.length) {
          if (active === 0) {
            options.signal?.removeEventListener("abort", onAbort);
            resolve();
          }
          return;
        }
        const id = nextBatch++;
        active++;
        worker.postMessage({ id, files: batches[id]!, options: extractOptions } satisfies ParseRequest);
      };
      for (const worker of pool) {
        worker.on("message", (message: ParseResponse) => {
          active--;
          for (const { index, extracted } of message.results) results[positions.get(index)!] = extracted;
          done += message.results.length;
          options.onProgress?.(done);
          feed(worker);
        });
        worker.on("error", reject);
        feed(worker);
      }
    });
  } finally {
    await Promise.all(pool.map((w) => w.terminate()));
  }
  return results;
}

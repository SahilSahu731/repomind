/**
 * Parse worker thread entry. Receives batches of files and returns their
 * extracted imports. Results are keyed by index, so completion order never
 * affects output (05 §3.11).
 */
import { parentPort } from "node:worker_threads";
import { extractFile, type ExtractOptions, type Extracted } from "./extractJs";

export interface ParseRequest {
  id: number;
  files: Array<{ index: number; abs: string; rel: string }>;
  options: ExtractOptions;
}

export interface ParseResponse {
  id: number;
  results: Array<{ index: number; extracted: Extracted }>;
}

parentPort?.on("message", (request: ParseRequest) => {
  const results = request.files.map((f) => ({
    index: f.index,
    extracted: extractFile(f.abs, f.rel, request.options),
  }));
  parentPort!.postMessage({ id: request.id, results } satisfies ParseResponse);
});

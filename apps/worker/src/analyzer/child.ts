import { readdir, writeFile } from "node:fs/promises";
import { AnalysisAbortedError, analyze, serializeGraph } from "@repomind/core";
import type { ChildMessage, StartMessage } from "./protocol";

/**
 * The analyzer child (05 §7.2, RM-0505). Forked with a memory cap and a minimal environment; it
 * reads only the extracted folder, writes the graph to `graphPath`, and reports over IPC.
 */

const send = (m: ChildMessage): Promise<void> =>
  new Promise((resolve) => {
    if (!process.send) return resolve();
    process.send(m, undefined, undefined, () => resolve());
  });

async function run(start: StartMessage): Promise<void> {
  try {
    if ((await readdir(start.root)).length === 0)
      return send({ type: "error", code: "REPO_EMPTY", message: "The repository has no files." });
    const { graph } = await analyze({
      root: start.root,
      mode: "hosted",
      limits: start.limits,
      source: start.source,
      // One parse thread: the worker already runs several jobs side by side.
      concurrency: 1,
      onProgress: (p) => void send({ type: "progress", step: p.step, done: p.done, total: p.total }),
    });
    // The engine only counts files it knows; no JS/TS source means nothing to map.
    if (graph.summary.sourceFiles === 0)
      return send({ type: "error", code: "LANGUAGE_UNSUPPORTED", message: "No JavaScript or TypeScript files." });
    await writeFile(start.graphPath, serializeGraph(graph));
    await send({ type: "result", graphPath: start.graphPath, summary: graph.summary });
  } catch (error) {
    if (error instanceof AnalysisAbortedError) await send({ type: "error", code: "ANALYSIS_TIMEOUT", message: error.message });
    else await send({ type: "error", code: "ANALYSIS_FAILED", message: error instanceof Error ? error.message : String(error) });
  }
}

process.once("message", (m: StartMessage) => {
  void run(m).finally(() => process.disconnect?.());
});

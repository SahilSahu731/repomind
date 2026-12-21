import ElkApi from "elkjs/lib/elk-api.js";
import type { ElkLike } from "./elk";

/**
 * ELK running in a Web Worker, for browsers (05 §4.2). The app supplies the
 * worker, typically `() => new Worker(new URL("elkjs/lib/elk-worker.min.js", import.meta.url))`,
 * so layouts of hundreds of nodes never block the main thread.
 */
export function createWorkerElk(workerFactory: () => unknown): ElkLike {
  const Elk = ElkApi as unknown as new (args: { workerFactory: () => unknown }) => ElkLike;
  return new Elk({ workerFactory });
}

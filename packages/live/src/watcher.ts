/**
 * File watcher (RM-1807): native recursive watching through @parcel/watcher, debounced into
 * batches of repo-relative paths. Chosen over `fs.watch({ recursive })` by measurement (ADR-021):
 * on Linux, Node's recursive watch dropped renames and deletes of existing folders under load.
 */
import path from "node:path";
import watcher from "@parcel/watcher";
import { ALWAYS_IGNORED_DIRS } from "@repomind/core";

/** The folder the live process keeps its own state in. Never watched, never analyzed. */
export const STATE_DIR = ".repomind";

export interface WatcherOptions {
  /** Quiet time before a batch is delivered. Default 150 ms. */
  debounceMs?: number;
  /** Longest a batch waits while changes keep coming. Default 1,000 ms. */
  maxWaitMs?: number;
  /** Receives each batch of changed paths (repo-relative, sorted, unique). */
  onBatch: (paths: string[]) => void;
  /** The watcher failed or overflowed; the caller should re-read everything. */
  onError: (error: Error) => void;
}

export interface Watcher {
  /** Delivers any pending batch now. */
  flush(): void;
  close(): Promise<void>;
}

/** Ignore patterns: always-ignored folders anywhere, and our own state folder. */
function ignorePatterns(): string[] {
  return [...[...ALWAYS_IGNORED_DIRS].map((d) => `**/${d}`), STATE_DIR];
}

export async function watchFolder(root: string, options: WatcherOptions): Promise<Watcher> {
  const debounceMs = options.debounceMs ?? 150;
  const maxWaitMs = options.maxWaitMs ?? 1000;
  let pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let firstAt = 0;
  let closed = false;

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (pending.size === 0 || closed) return;
    const batch = [...pending].sort();
    pending = new Set();
    options.onBatch(batch);
  };

  const subscription = await watcher.subscribe(
    root,
    (error, events) => {
      if (closed) return;
      if (error) {
        pending = new Set();
        clearTimeout(timer);
        options.onError(error);
        return;
      }
      for (const e of events) {
        const rel = path.relative(root, e.path).split(path.sep).join("/");
        if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
        if (rel === STATE_DIR || rel.startsWith(`${STATE_DIR}/`)) continue;
        if (pending.size === 0) firstAt = Date.now();
        pending.add(rel);
      }
      if (pending.size === 0) return;
      clearTimeout(timer);
      const wait = Math.max(0, Math.min(debounceMs, firstAt + maxWaitMs - Date.now()));
      timer = setTimeout(flush, wait);
    },
    { ignore: ignorePatterns() },
  );

  return {
    flush,
    async close() {
      closed = true;
      clearTimeout(timer);
      await subscription.unsubscribe();
    },
  };
}

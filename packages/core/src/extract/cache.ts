import type { ExtractOptions, Extracted } from "./extractJs";

/**
 * File metadata that decides whether a cached parse result is still valid. Nanosecond mtime and
 * ctime catch writes that keep the same size; ctime also changes when a tool resets mtime.
 */
export interface FileStamp {
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}

interface Entry {
  stamp: FileStamp;
  extracted: Extracted;
}

/**
 * Parse results kept between analyses of the same folder (RM-1801), so watch mode and the live
 * graph re-parse only the files that changed. Parse results depend only on a file's bytes and
 * the parse limits, so reusing them never changes the graph.
 *
 * Keyed by repo-relative path. One cache belongs to one root; don't share it between folders.
 */
export class ParseCache {
  readonly #entries = new Map<string, Entry>();
  readonly #dirty = new Set<string>();
  #limitsKey: string | null = null;

  /** Number of cached files. */
  get size(): number {
    return this.#entries.size;
  }

  /**
   * Forces these repo-relative paths to be parsed again on the next analysis, whatever their
   * stamps say. A watcher calls this with the paths it saw change.
   */
  invalidate(paths: Iterable<string>): void {
    for (const p of paths) this.#dirty.add(p);
  }

  /** Drops every entry. */
  clear(): void {
    this.#entries.clear();
    this.#dirty.clear();
  }

  /** @internal Called by `analyze()`: different limits give different parse results, so they reset the cache. */
  useLimits(options: ExtractOptions): void {
    const key = `${options.maxParseBytes}:${options.maxImportsPerFile}`;
    if (key !== this.#limitsKey) {
      this.#entries.clear();
      this.#limitsKey = key;
    }
  }

  /** @internal The cached result for `path`, if its stamp still matches and it wasn't invalidated. */
  lookup(path: string, stamp: FileStamp | null): Extracted | undefined {
    if (!stamp || this.#dirty.has(path)) return undefined;
    const entry = this.#entries.get(path);
    if (!entry) return undefined;
    const s = entry.stamp;
    return s.size === stamp.size && s.mtimeNs === stamp.mtimeNs && s.ctimeNs === stamp.ctimeNs
      ? entry.extracted
      : undefined;
  }

  /** @internal True when `path` was parsed at exactly this stamp and not invalidated since. */
  has(path: string, stamp: FileStamp): boolean {
    return this.lookup(path, stamp) !== undefined;
  }

  /** @internal Stores a fresh result. Without a stamp (the file vanished mid-analysis) nothing is kept. */
  store(path: string, stamp: FileStamp | null, extracted: Extracted): void {
    this.#dirty.delete(path);
    if (stamp) this.#entries.set(path, { stamp, extracted });
    else this.#entries.delete(path);
  }

  /** @internal Keeps only `paths`: files that were deleted, ignored or moved drop out. */
  retain(paths: ReadonlySet<string>): void {
    for (const p of this.#entries.keys()) if (!paths.has(p)) this.#entries.delete(p);
    for (const p of this.#dirty) if (!paths.has(p)) this.#dirty.delete(p);
  }
}

/** Creates an empty parse cache for `analyze({ cache })`. */
export function createParseCache(): ParseCache {
  return new ParseCache();
}

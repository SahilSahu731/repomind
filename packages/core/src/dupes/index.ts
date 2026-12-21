/**
 * Function fingerprints of a folder's source files, kept current (RM-1805). Node only.
 *
 * Kept apart from `analyze()` on purpose: fingerprinting in the parse path cost 25% of parse time
 * on one thread and far more with parse workers (shipping fingerprints back), against a budget of
 * 15%. Here it never delays an analysis: the live host fills the index in the background and then
 * refreshes only the files that change.
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { RepoGraph } from "../graph/types";
import { fingerprintFunctions, type FunctionPrint } from "./fingerprint";

/** Bigger files are skipped (minified or generated code). */
const MAX_BYTES = 512 * 1024;

interface Entry {
  size: bigint;
  mtimeNs: bigint;
  functions: FunctionPrint[];
}

/** Source files worth comparing: hand-written code, not tests, types or generated files. */
export function fingerprintable(graph: RepoGraph): string[] {
  return graph.files
    .filter((f) => f.kind === "source" && /\.(?:[mc]?[jt]sx?)$/.test(f.path) && !/\.d\.[mc]?ts$/.test(f.path))
    .map((f) => f.path);
}

export class FunctionIndex {
  readonly root: string;
  readonly #entries = new Map<string, Entry>();
  #version = 0;
  #view: Map<string, FunctionPrint[]> | null = null;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  /** Bumped whenever any file's fingerprints change. */
  get version(): number {
    return this.#version;
  }

  /** Files with at least one fingerprinted function, by path. */
  get functions(): ReadonlyMap<string, FunctionPrint[]> {
    if (!this.#view) {
      this.#view = new Map();
      for (const p of [...this.#entries.keys()].sort()) {
        const fns = this.#entries.get(p)!.functions;
        if (fns.length > 0) this.#view.set(p, fns);
      }
    }
    return this.#view;
  }

  /** Re-reads these repo-relative paths if they changed on disk; drops missing ones. True if anything changed. */
  update(paths: Iterable<string>): boolean {
    let changed = false;
    for (const rel of paths) changed = this.#refresh(rel) || changed;
    if (changed) {
      this.#version++;
      this.#view = null;
    }
    return changed;
  }

  /** Drops every file except these. */
  retain(keep: ReadonlySet<string>): boolean {
    let changed = false;
    for (const p of [...this.#entries.keys()]) {
      if (!keep.has(p)) {
        this.#entries.delete(p);
        changed = true;
      }
    }
    if (changed) {
      this.#version++;
      this.#view = null;
    }
    return changed;
  }

  /**
   * Brings the index in line with the graph's source files, `chunk` files at a time, yielding to
   * the event loop in between so a server stays responsive.
   */
  async sync(graph: RepoGraph, options: { chunk?: number; signal?: AbortSignal } = {}): Promise<void> {
    const files = fingerprintable(graph);
    this.retain(new Set(files));
    const chunk = options.chunk ?? 200;
    for (let i = 0; i < files.length; i += chunk) {
      options.signal?.throwIfAborted();
      this.update(files.slice(i, i + chunk));
      if (i + chunk < files.length) await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  #refresh(rel: string): boolean {
    const abs = path.join(this.root, rel);
    let st;
    try {
      st = statSync(abs, { bigint: true });
    } catch {
      return this.#entries.delete(rel);
    }
    const old = this.#entries.get(rel);
    if (old && old.size === st.size && old.mtimeNs === st.mtimeNs) return false;
    let functions: FunctionPrint[] = [];
    if (st.isFile() && st.size <= MAX_BYTES) {
      try {
        functions = fingerprintFunctions(readFileSync(abs, "utf8"));
      } catch {
        functions = [];
      }
    }
    this.#entries.set(rel, { size: st.size, mtimeNs: st.mtimeNs, functions });
    const same = old && old.functions.length === functions.length && old.functions.every((f, i) => sameFunction(f, functions[i]!));
    return !same;
  }
}

function sameFunction(a: FunctionPrint, b: FunctionPrint): boolean {
  return (
    a.name === b.name &&
    a.line === b.line &&
    a.endLine === b.endLine &&
    a.prints.length === b.prints.length &&
    a.prints.every((p, i) => p === b.prints[i])
  );
}

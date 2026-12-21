import { lstat, opendir, readFile } from "node:fs/promises";
import path from "node:path";
import ignore, { type Ignore } from "ignore";
import picomatch from "picomatch";
import { BINARY_EXTENSIONS } from "../classify";
import type { DiagnosticCode } from "../graph/types";
import { compareBytes, extname } from "../paths";
import { GitAttributes } from "./gitattributes";

/** Always-ignored folders (05 §3.2 step 2). */
export const ALWAYS_IGNORED_DIRS: ReadonlySet<string> = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "bower_components",
  "jspm_packages",
  "vendor",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".astro",
  ".turbo",
  ".vercel",
  ".netlify",
  ".cache",
  ".parcel-cache",
  ".vite",
  "coverage",
  ".nyc_output",
  "storybook-static",
  "target",
  ".venv",
  "venv",
  "__pycache__",
  ".mypy_cache",
  ".pytest_cache",
  ".tox",
  ".idea",
  ".vscode",
  ".yarn",
  ".pnpm-store",
]);

export interface DiscoveredFile {
  /** Repo-relative POSIX path. */
  path: string;
  /** `linguist-generated` in .gitattributes. */
  generated: boolean;
  /** Known binary extension. */
  binary: boolean;
}

export interface DiscoveryResult {
  /** Sorted by path. */
  files: DiscoveredFile[];
  /** Every directory that contains a kept file or folder, sorted; includes "". */
  dirs: Set<string>;
  skipped: Array<{ path: string; code: DiagnosticCode }>;
  truncated: boolean;
}

export interface DiscoveryOptions {
  root: string;
  /**
   * Apply `.gitignore` files (default true). Turn off for tarballs: they only
   * contain tracked files, and tracked files can match ignore patterns (zod's
   * package ignores every package.json but commits its own).
   */
  respectGitignore?: boolean;
  exclude?: readonly string[];
  maxFiles: number;
  signal?: AbortSignal;
}

interface IgnoreScope {
  base: string;
  ig: Ignore;
}

/**
 * Breadth-first walk of `root` with `fs.opendir`, never following symlinks.
 * Applies always-ignored folders, nested `.gitignore` files, `analysis.exclude`,
 * and `.gitattributes` linguist attributes (05 §3.2).
 */
export async function discoverFiles(options: DiscoveryOptions): Promise<DiscoveryResult> {
  return new Discoverer(options).walkAll();
}

/** Thrown inside a walk when it hits `maxFiles`; only a full walk reports truncation. */
class Truncated extends Error {}

/**
 * Discovery that can be patched (RM-1802). `walkAll()` is the full walk; afterwards `patch(paths)`
 * updates the result from a list of changed paths without walking the whole tree again. A patched
 * result always equals what a full walk would return; when that can't be guaranteed (ignore or
 * attributes files changed, the file limit is involved), `patch()` returns null and the caller
 * walks again.
 */
export class Discoverer {
  readonly #options: DiscoveryOptions;
  readonly #excluded: ((path: string) => boolean) | null;
  #attributes = new GitAttributes();
  /** Every kept directory and the ignore scopes that apply to its entries (its own .gitignore included). */
  #dirScopes = new Map<string, IgnoreScope[]>();
  /** Every kept file before .gitattributes filtering, by path. */
  #files = new Map<string, DiscoveredFile>();
  #truncated = false;
  #walked = false;

  constructor(options: DiscoveryOptions) {
    this.#options = options;
    this.#excluded =
      options.exclude && options.exclude.length > 0 ? picomatch([...options.exclude], { dot: true }) : null;
  }

  /** Walks the whole tree. */
  async walkAll(): Promise<DiscoveryResult> {
    this.#attributes = new GitAttributes();
    this.#dirScopes = new Map();
    this.#files = new Map();
    this.#truncated = false;
    try {
      await this.#walk([["", []]], true);
    } catch (error) {
      if (!(error instanceof Truncated)) throw error;
      this.#truncated = true;
    }
    this.#walked = true;
    return this.#result();
  }

  /**
   * Updates the last result for paths that were added, changed, removed or renamed (files or
   * folders, repo-relative POSIX). Returns null when only a full walk gives the right answer.
   */
  async patch(paths: Iterable<string>): Promise<DiscoveryResult | null> {
    if (!this.#walked || this.#truncated) return null;
    for (const p of [...new Set(paths)].sort(compareBytes)) {
      if (p === "") return null;
      const name = p.slice(p.lastIndexOf("/") + 1);
      // Ignore and attribute files change what is kept everywhere below them.
      if (name === ".gitignore" || name === ".gitattributes") return null;
      if (!(await this.#apply(p))) return null;
    }
    if (this.#files.size > this.#options.maxFiles) return null;
    return this.#result();
  }

  /** Brings one path up to date. Returns false when the caller must walk again. */
  async #apply(rel: string): Promise<boolean> {
    let kind: "file" | "dir" | "none" = "none";
    try {
      const st = await lstat(path.join(this.#options.root, rel));
      kind = st.isSymbolicLink() ? "none" : st.isDirectory() ? "dir" : st.isFile() ? "file" : "none";
    } catch {
      kind = "none";
    }

    // Whatever it was before goes; whatever it is now is added back below.
    if (!this.#remove(rel)) return false;
    if (kind === "none") return true;

    // The nearest known ancestor folder, and the first unknown folder below it (if any).
    const parts = rel.split("/");
    let known = "";
    let depth = 0;
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (!this.#dirScopes.has(dir)) break;
      known = dir;
      depth = i;
    }
    if (!this.#dirScopes.has(known)) return true; // root unknown: nothing kept
    const scopes = this.#dirScopes.get(known)!;
    const firstUnknown = depth + 1 < parts.length ? parts.slice(0, depth + 1).join("/") : null;

    if (firstUnknown !== null) {
      // A new folder (or a file inside one): walk it the way the full walk would.
      if (!this.#keepDir(firstUnknown, scopes)) return true;
      return this.#walkSubtree(firstUnknown, scopes);
    }
    if (kind === "dir") {
      if (!this.#keepDir(rel, scopes)) return true;
      return this.#walkSubtree(rel, scopes);
    }
    if (isIgnored(scopes, rel, false) || this.#excluded?.(rel)) return true;
    this.#files.set(rel, { path: rel, generated: false, binary: BINARY_EXTENSIONS.has(extname(rel)) });
    return true;
  }

  /** Forgets `rel` and, if it was a folder, everything below it. False if that loses attributes. */
  #remove(rel: string): boolean {
    const prefix = `${rel}/`;
    for (const p of [...this.#files.keys()]) {
      if (p === rel || p.startsWith(prefix)) {
        if (p === ".gitattributes" || p.endsWith("/.gitattributes")) return false;
        this.#files.delete(p);
      }
    }
    for (const d of [...this.#dirScopes.keys()])
      if (d === rel || d.startsWith(prefix)) this.#dirScopes.delete(d);
    return true;
  }

  #keepDir(rel: string, parentScopes: IgnoreScope[]): boolean {
    const name = rel.slice(rel.lastIndexOf("/") + 1);
    if (ALWAYS_IGNORED_DIRS.has(name)) return false;
    return !(isIgnored(parentScopes, rel, true) || this.#excluded?.(`${rel}/`) || this.#excluded?.(rel));
  }

  async #walkSubtree(rel: string, parentScopes: IgnoreScope[]): Promise<boolean> {
    const attributeRules = this.#attributes.size;
    try {
      await this.#walk([[rel, parentScopes]], false);
    } catch (error) {
      if (error instanceof Truncated) return false;
      throw error;
    }
    // A new .gitattributes below changes rule order; leave that to a full walk.
    return this.#attributes.size === attributeRules;
  }

  /** The breadth-first walk shared by `walkAll()` and patches. */
  async #walk(start: Array<[string, IgnoreScope[]]>, full: boolean): Promise<void> {
    const { root, maxFiles, signal } = this.#options;
    // A folder counts as kept when it is queued, even if it can't be opened (as the full walk always did).
    for (const [dir, inherited] of start) this.#dirScopes.set(dir, inherited);
    let queue = start;
    while (queue.length > 0) {
      const next: Array<[string, IgnoreScope[]]> = [];
      for (const [dir, inherited] of queue) {
        signal?.throwIfAborted();
        const abs = dir === "" ? root : path.join(root, dir);
        const entries: Array<{ name: string; isDir: boolean }> = [];
        let handle;
        try {
          handle = await opendir(abs);
        } catch {
          continue;
        }
        for await (const entry of handle) {
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) entries.push({ name: entry.name, isDir: true });
          else if (entry.isFile()) entries.push({ name: entry.name, isDir: false });
        }
        entries.sort((a, b) => compareBytes(a.name, b.name));

        let scopes = inherited;
        if (
          this.#options.respectGitignore !== false &&
          entries.some((e) => !e.isDir && e.name === ".gitignore")
        ) {
          const content = await readFile(path.join(abs, ".gitignore"), "utf8").catch(() => "");
          scopes = [...inherited, { base: dir, ig: ignore({ allowRelativePaths: true }).add(content) }];
        }
        if (entries.some((e) => !e.isDir && e.name === ".gitattributes")) {
          this.#attributes.add(dir, await readFile(path.join(abs, ".gitattributes"), "utf8").catch(() => ""));
        }
        this.#dirScopes.set(dir, scopes);

        for (const entry of entries) {
          const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
          if (entry.isDir) {
            if (ALWAYS_IGNORED_DIRS.has(entry.name)) continue;
            if (isIgnored(scopes, rel, true) || this.#excluded?.(`${rel}/`) || this.#excluded?.(rel))
              continue;
            next.push([rel, scopes]);
            this.#dirScopes.set(rel, scopes);
          } else {
            if (isIgnored(scopes, rel, false) || this.#excluded?.(rel)) continue;
            if (this.#files.size >= maxFiles && (full || !this.#files.has(rel))) throw new Truncated();
            this.#files.set(rel, {
              path: rel,
              generated: false,
              binary: BINARY_EXTENSIONS.has(extname(rel)),
            });
          }
        }
      }
      queue = next;
    }
  }

  #result(): DiscoveryResult {
    const skipped: DiscoveryResult["skipped"] = [];
    const kept: DiscoveredFile[] = [];
    for (const raw of this.#files.values()) {
      const file = { ...raw };
      if (this.#attributes.size > 0) {
        const attrs = this.#attributes.lookup(file.path);
        if (attrs.vendored) {
          skipped.push({ path: file.path, code: "VENDORED" });
          continue;
        }
        file.generated = attrs.generated;
      }
      kept.push(file);
    }
    kept.sort((a, b) => compareBytes(a.path, b.path));
    skipped.sort((a, b) => compareBytes(a.path, b.path));
    return { files: kept, dirs: new Set(this.#dirScopes.keys()), skipped, truncated: this.#truncated };
  }
}

/** Deeper `.gitignore` files win, so a nested `!pattern` can re-include a path. */
function isIgnored(scopes: IgnoreScope[], rel: string, isDir: boolean): boolean {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i]!;
    const local = scope.base === "" ? rel : rel.slice(scope.base.length + 1);
    const result = scope.ig.test(isDir ? `${local}/` : local);
    if (result.unignored) return false;
    if (result.ignored) return true;
  }
  return false;
}

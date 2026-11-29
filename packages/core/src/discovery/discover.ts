import { opendir, readFile } from "node:fs/promises";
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
  const { root, maxFiles, signal } = options;
  const excluded =
    options.exclude && options.exclude.length > 0 ? picomatch([...options.exclude], { dot: true }) : null;
  const attributes = new GitAttributes();
  const files: DiscoveredFile[] = [];
  const dirs = new Set<string>([""]);
  let truncated = false;

  // Queue of [dir, ignore scopes that apply to it].
  let queue: Array<[string, IgnoreScope[]]> = [["", []]];
  outer: while (queue.length > 0) {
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
      if (options.respectGitignore !== false && entries.some((e) => !e.isDir && e.name === ".gitignore")) {
        const content = await readFile(path.join(abs, ".gitignore"), "utf8").catch(() => "");
        scopes = [...inherited, { base: dir, ig: ignore({ allowRelativePaths: true }).add(content) }];
      }
      if (entries.some((e) => !e.isDir && e.name === ".gitattributes")) {
        attributes.add(dir, await readFile(path.join(abs, ".gitattributes"), "utf8").catch(() => ""));
      }

      for (const entry of entries) {
        const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
        if (entry.isDir) {
          if (ALWAYS_IGNORED_DIRS.has(entry.name)) continue;
          if (isIgnored(scopes, rel, true) || excluded?.(`${rel}/`) || excluded?.(rel)) continue;
          dirs.add(rel);
          next.push([rel, scopes]);
        } else {
          if (isIgnored(scopes, rel, false) || excluded?.(rel)) continue;
          if (files.length >= maxFiles) {
            truncated = true;
            break outer;
          }
          files.push({ path: rel, generated: false, binary: BINARY_EXTENSIONS.has(extname(rel)) });
        }
      }
    }
    queue = next;
  }

  const skipped: DiscoveryResult["skipped"] = [];
  const kept: DiscoveredFile[] = [];
  for (const file of files) {
    if (attributes.size > 0) {
      const attrs = attributes.lookup(file.path);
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
  return { files: kept, dirs, skipped, truncated };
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

import { createReadStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { ALWAYS_IGNORED_DIRS } from "@repomind/core";
import * as tar from "tar";
import { JobError } from "../runtime/errors";

/**
 * Step 4 (05 §7.4, RM-0504, 07 T1–T3): extract with node-tar in strict mode behind an entry filter.
 * Only regular files and directories are written; links, devices, FIFOs, absolute paths, `..`, NUL
 * bytes, over-long paths and always-ignored folders never reach the disk. Never shells out to `tar`.
 */

export interface ExtractLimits {
  /** Stop with REPO_TOO_LARGE past this many files (50,000 on demand). */
  maxFiles: number;
  /** Stop with REPO_TOO_LARGE past this many extracted bytes (1 GB). */
  maxBytes: number;
  /** Skip (and record) files larger than this (5 MB). */
  maxFileBytes: number;
  /** Reject paths longer than this many bytes (1,024). */
  maxPathBytes: number;
}

export const DEFAULT_EXTRACT_LIMITS: ExtractLimits = {
  maxFiles: 50_000,
  maxBytes: 2 ** 30,
  maxFileBytes: 5 * 2 ** 20,
  maxPathBytes: 1024,
};

export type SkipReason = "link" | "special" | "unsafe-path" | "ignored-dir" | "too-large";

export interface ExtractResult {
  files: number;
  bytes: number;
  skipped: Array<{ path: string; reason: SkipReason }>;
  /** mtime of the top-level folder: GitHub tarballs stamp every entry with the commit time. */
  commitDate: Date | null;
}

/** Deeper paths are a nesting bomb, not source code. */
const MAX_DEPTH = 128;
const ALLOWED_TYPES = new Set(["File", "OldFile", "ContiguousFile", "Directory"]);
const LINK_TYPES = new Set(["SymbolicLink", "Link"]);

/** Classifies one entry; `null` means extract it. Exported for tests. */
export function checkEntry(
  rawPath: string,
  type: string,
  size: number,
  limits: ExtractLimits,
): { reason: SkipReason; path: string } | null {
  // GitHub tarballs wrap everything in `owner-repo-sha/`; judge the path as it will be written.
  const path = rawPath.split("/").slice(1).join("/");
  if (LINK_TYPES.has(type)) return { reason: "link", path };
  if (!ALLOWED_TYPES.has(type)) return { reason: "special", path };
  if (
    rawPath.includes("\0") ||
    rawPath.startsWith("/") ||
    /^[A-Za-z]:/.test(rawPath) ||
    rawPath.includes("\\") ||
    Buffer.byteLength(path) > limits.maxPathBytes ||
    rawPath.split("/").length > MAX_DEPTH ||
    rawPath.split("/").some((s) => s === "..")
  )
    return { reason: "unsafe-path", path };
  const segments = path.split("/").filter(Boolean);
  if (segments.some((s) => ALWAYS_IGNORED_DIRS.has(s))) return { reason: "ignored-dir", path };
  if (type !== "Directory" && size > limits.maxFileBytes) return { reason: "too-large", path };
  return null;
}

export async function extractTarball(input: {
  file: string;
  cwd: string;
  limits?: Partial<ExtractLimits>;
  signal?: AbortSignal;
}): Promise<ExtractResult> {
  const limits = { ...DEFAULT_EXTRACT_LIMITS, ...input.limits };
  await mkdir(input.cwd, { recursive: true, mode: 0o700 });
  const result: ExtractResult = { files: 0, bytes: 0, skipped: [], commitDate: null };
  let limitError: JobError | null = null;

  const filter = (path: string, entry: tar.ReadEntry): boolean => {
    if (result.commitDate === null && entry.mtime) result.commitDate = entry.mtime;
    const size = entry.size ?? 0;
    const skip = checkEntry(path, entry.type, size, limits);
    if (skip) {
      if (skip.path && skip.reason !== "ignored-dir" && result.skipped.length < 1000) result.skipped.push(skip);
      return false;
    }
    // Never trust modes from the archive: plain private files and folders only.
    if (entry.type === "Directory") {
      entry.mode = 0o700;
      return Boolean(path.split("/").slice(1).join("/"));
    }
    entry.mode = 0o600;
    result.files++;
    result.bytes += size;
    if (result.files > limits.maxFiles || result.bytes > limits.maxBytes) {
      limitError = new JobError(
        "REPO_TOO_LARGE",
        result.files > limits.maxFiles ? `More than ${limits.maxFiles} files` : `More than ${Math.round(limits.maxBytes / 2 ** 20)} MB of files`,
        { permanent: true },
      );
      // Throwing from the filter stops the extraction.
      throw limitError;
    }
    return true;
  };

  try {
    await tar.extract({
      input: createReadStream(input.file, input.signal ? { signal: input.signal } : {}),
      cwd: input.cwd,
      strip: 1,
      // Warnings are errors: anything unexpected stops the extraction.
      strict: true,
      preservePaths: false,
      preserveOwner: false,
      noMtime: true,
      maxDepth: 256,
      dmode: 0o700,
      fmode: 0o600,
      filter,
    });
  } catch (error) {
    // In-flight file writes may still land after a failure; wait before the caller cleans up.
    await sleep(200);
    if (limitError) throw limitError;
    if (input.signal?.aborted) throw error;
    throw new JobError("ANALYSIS_FAILED", `Couldn't extract the repository: ${(error as Error).message}`);
  }
  if (limitError) throw limitError;
  return result;
}

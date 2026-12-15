/**
 * RepoMind graph format v1 (RGF). The contract between the engine, storage,
 * viewer, CLI, MCP, and anyone building on our exports. Mirrors roadmap 05 §2.
 */

/** Bump whenever the engine's output can change for the same input (05 §3.11). */
export const ENGINE_COMPAT = 3;

export const GRAPH_FORMAT = "repomind-graph";
export const GRAPH_VERSION = 1;

export interface RepoGraph {
  format: typeof GRAPH_FORMAT;
  version: typeof GRAPH_VERSION;
  engine: { name: "@repomind/core"; version: string; compat: number };
  source: GraphSource;
  summary: GraphSummary;
  /** Sorted by path (byte order), unique. */
  files: FileNode[];
  /** External packages, sorted by name, unique. */
  packages: PackageNode[];
  /** File → file, sorted by [from, to], unique pairs. */
  edges: FileEdge[];
  /** File → package, sorted by [from, pkg], unique pairs. */
  packageEdges: PackageEdge[];
  /** Monorepo packages, sorted by dir. */
  workspaces: Workspace[];
  /** Sorted by file. */
  entryPoints: EntryPoint[];
  /** Strongly connected components: sorted file indices; list sorted by first index. */
  cycles: number[][];
  diagnostics: Diagnostics;
  /** Only in local mode (CLI, MCP, VS Code); never in hosted artifacts. */
  importSites?: ImportSite[];
}

export interface GraphSource {
  kind: "github" | "local";
  owner?: string;
  repo?: string;
  githubRepoId?: number;
  /** 40 lowercase hex characters. */
  commitSha?: string;
  /** As requested, e.g. "main". */
  ref?: string;
  /** ISO 8601 UTC; the only non-deterministic field. */
  analyzedAt: string;
}

export interface GraphSummary {
  files: number;
  sourceFiles: number;
  edges: number;
  packages: number;
  cycles: number;
  entryPoints: number;
  /** Total lines of parsed files. */
  loc: number;
  languages: Partial<Record<LanguageId, number>>;
  /** e.g. ["next", "react"], sorted. */
  frameworks: string[];
  /** A limit was hit (see diagnostics.totals). */
  truncated: boolean;
}

export const LANGUAGE_IDS = ["ts", "tsx", "js", "jsx", "json", "css", "asset", "py", "other"] as const;
export type LanguageId = (typeof LANGUAGE_IDS)[number];

export const FILE_KINDS = ["source", "test", "story", "config", "types", "generated", "asset"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export interface FileNode {
  path: string;
  lang: LanguageId;
  kind: FileKind;
  /** 0 for files that were not parsed. */
  loc: number;
  bytes: number;
  /** Index into `workspaces`. */
  workspace?: number;
  /** FileFlags bitmask. */
  flags: number;
}

export const FileFlags = {
  /** Appears in entryPoints. */
  ENTRY: 1,
  /** Index file that only re-exports. */
  BARREL: 2,
  /** The parser reported errors; edges may be partial. */
  PARSE_ERROR: 4,
  /** Over the parse size limit; no edges extracted. */
  TOO_LARGE: 8,
  /** Source file with no edges in or out, not an entry point. */
  ORPHAN: 16,
} as const;

export const PACKAGE_KINDS = ["npm", "builtin", "url", "unknown"] as const;
export interface PackageNode {
  /** "react", "@tanstack/react-query", "node:fs", "https://esm.sh/x" */
  name: string;
  kind: (typeof PACKAGE_KINDS)[number];
}

/** Tuples keep artifacts small: [from, to, EdgeFlags]. */
export type FileEdge = [from: number, to: number, flags: number];
export type PackageEdge = [from: number, pkg: number, flags: number];

export const EdgeFlags = {
  /** import … from "x" */
  STATIC: 1,
  /** import("x") with a literal */
  DYNAMIC: 2,
  /** require("x"), import x = require("x") */
  REQUIRE: 4,
  /** Set only if EVERY import between the pair is type-only. */
  TYPE_ONLY: 8,
  /** export … from "x", export * from "x" */
  REEXPORT: 16,
  /** import "x" */
  SIDE_EFFECT: 32,
} as const;

export const ALL_EDGE_FLAGS = 63;

export interface Workspace {
  name: string;
  /** Repo-relative. */
  dir: string;
}

export interface EntryPoint {
  file: number;
  reasons: EntryReason[];
}

export const ENTRY_REASONS = [
  "package-main",
  "package-bin",
  "package-exports",
  "next-app",
  "next-pages",
  "next-middleware",
  "next-instrumentation",
  "vite-html",
  "react-router-route",
  "astro-page",
  "expo-route",
  "config-entry",
  "no-dependents",
] as const;
export type EntryReason = (typeof ENTRY_REASONS)[number];

export const DIAGNOSTIC_CODES = [
  "PARSE_ERROR",
  "FILE_TOO_LARGE",
  "BINARY",
  "VENDORED",
  "UNRESOLVED_RELATIVE",
  "UNRESOLVED_ALIAS",
  "UNRESOLVED_WORKSPACE",
  "BUILT_WORKSPACE_ENTRY",
  "DYNAMIC_EXPRESSION",
  "UNSUPPORTED_PATTERN",
  "TSCONFIG_EXTENDS_MISSING",
  "CONFIG_INVALID",
  "LIMIT_FILES",
  "LIMIT_SOURCE_FILES",
  "LIMIT_IMPORTS",
] as const;
export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

export interface Diagnostics {
  /** First 2,000. */
  unresolved: Array<{ file: number; specifier: string; code: DiagnosticCode }>;
  /** First 2,000. */
  skipped: Array<{ path: string; code: DiagnosticCode }>;
  /** Full counts. */
  totals: Partial<Record<DiagnosticCode, number>>;
}

/** Cap on each diagnostics list (05 §2). */
export const DIAGNOSTICS_LIST_CAP = 2000;

export interface ImportSite {
  file: number;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
  specifier: string;
  flags: number;
  /** Resolved target, if any. */
  to?: number;
  pkg?: number;
}

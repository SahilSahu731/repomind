# 05 · Low-level design

The exact formats, algorithms, tables, and interfaces. When a ticket's **Refs** says "LLD §N", this is where to look. If you change the behavior, change this file in the same PR.

**Contents**
1. Conventions
2. Graph format v1
3. Engine internals
4. Layout and rendering
5. Database schema
6. Job queue
7. Worker pipeline
8. Artifact storage
9. HTTP API v1
10. Web routes and URL rules
11. GitHub App
12. Rules file (`.repomind.yml`)
13. CLI
14. MCP server
15. Browser extension
16. VS Code extension
17. Email (weekly digest)
18. Analytics events
19. Configuration and environment variables
20. HTTP caching headers
21. Observability fields

---

## 1. Conventions

| Topic | Rule |
|---|---|
| IDs | Postgres `uuid` (`gen_random_uuid()`) for our rows. GitHub ids (`bigint`) are stored as-is in their own columns. |
| Time | `timestamptz`, always UTC. ISO 8601 strings in JSON. |
| Names | DB: `snake_case`. TypeScript: `camelCase` fields, `PascalCase` types. API JSON: `camelCase`. Env vars: `UPPER_SNAKE`. Analytics events: `snake_case`. Error codes: `UPPER_SNAKE`. |
| Paths | Repo-relative POSIX paths, no leading `./` or `/`, case preserved, compared byte-wise. |
| Commit SHAs | 40 lowercase hex characters. Short SHAs are only for display (7 characters). |
| Repo names | Stored with GitHub's casing; looked up case-insensitively via `full_name_lower`. |
| Money, plans | Not in v1. |

---

## 2. Graph format v1

The RepoMind graph format (RGF) is the contract between the engine, storage, viewer, CLI, MCP, and anyone building on our exports. Types live in `packages/core/src/graph/types.ts`. A zod schema and a published JSON Schema (`packages/core/schema/graph-v1.json`) are generated from them.

```ts
export interface RepoGraph {
  format: "repomind-graph";
  version: 1;
  engine: { name: "@repomind/core"; version: string; compat: number };
  source: GraphSource;
  summary: GraphSummary;
  files: FileNode[];             // sorted by path (byte order), unique
  packages: PackageNode[];       // external packages, sorted by name, unique
  edges: FileEdge[];             // file → file, sorted by [from, to], unique pairs
  packageEdges: PackageEdge[];   // file → package, sorted by [from, pkg], unique pairs
  workspaces: Workspace[];       // monorepo packages, sorted by dir
  entryPoints: EntryPoint[];     // sorted by file
  cycles: number[][];            // strongly connected components: sorted file indices; list sorted by first index
  diagnostics: Diagnostics;
  importSites?: ImportSite[];    // only in local mode (CLI, MCP, VS Code); never in hosted artifacts
}

export interface GraphSource {
  kind: "github" | "local";
  owner?: string;
  repo?: string;
  githubRepoId?: number;
  commitSha?: string;            // 40 hex
  ref?: string;                  // as requested, e.g. "main"
  analyzedAt: string;            // ISO 8601 UTC, the only non-deterministic field
}

export interface GraphSummary {
  files: number;                 // nodes in `files`
  sourceFiles: number;           // kind === "source"
  edges: number;
  packages: number;
  cycles: number;
  entryPoints: number;
  loc: number;                   // total lines of parsed files
  languages: Partial<Record<LanguageId, number>>;
  frameworks: string[];          // e.g. ["next", "react"], sorted
  truncated: boolean;            // a limit was hit (see diagnostics.totals)
}

export type LanguageId = "ts" | "tsx" | "js" | "jsx" | "json" | "css" | "asset" | "py" | "other";
export type FileKind = "source" | "test" | "story" | "config" | "types" | "generated" | "asset";

export interface FileNode {
  path: string;
  lang: LanguageId;
  kind: FileKind;
  loc: number;                   // 0 for files that were not parsed
  bytes: number;
  workspace?: number;            // index into `workspaces`
  flags: number;                 // FileFlags bitmask
}

export const FileFlags = {
  ENTRY: 1,          // appears in entryPoints
  BARREL: 2,         // index file that only re-exports
  PARSE_ERROR: 4,    // the parser reported errors; edges may be partial
  TOO_LARGE: 8,      // over the parse size limit; no edges extracted
  ORPHAN: 16,        // source file with no edges in or out, not an entry point
} as const;

export interface PackageNode {
  name: string;      // "react", "@tanstack/react-query", "node:fs", "https://esm.sh/x"
  kind: "npm" | "builtin" | "url" | "unknown";
}

/** Tuples keep artifacts small: [from, to, EdgeFlags]. */
export type FileEdge = [from: number, to: number, flags: number];
export type PackageEdge = [from: number, pkg: number, flags: number];

export const EdgeFlags = {
  STATIC: 1,         // import … from "x"
  DYNAMIC: 2,        // import("x") with a literal
  REQUIRE: 4,        // require("x"), import x = require("x")
  TYPE_ONLY: 8,      // set only if EVERY import between the pair is type-only
  REEXPORT: 16,      // export … from "x", export * from "x"
  SIDE_EFFECT: 32,   // import "x"
} as const;

export interface Workspace { name: string; dir: string }        // dir: repo-relative
export interface EntryPoint { file: number; reasons: EntryReason[] }
export type EntryReason =
  | "package-main" | "package-bin" | "package-exports"
  | "next-app" | "next-pages" | "next-middleware" | "next-instrumentation"
  | "vite-html" | "react-router-route" | "astro-page" | "expo-route"
  | "config-entry"      // listed in .repomind.yml analysis.entryPoints
  | "no-dependents";    // fallback (§3.8)

export interface Diagnostics {
  unresolved: Array<{ file: number; specifier: string; code: DiagnosticCode }>;  // first 2,000
  skipped: Array<{ path: string; code: DiagnosticCode }>;                        // first 2,000
  totals: Partial<Record<DiagnosticCode, number>>;                               // full counts
}

export interface ImportSite {
  file: number; line: number; column: number;   // 1-based
  specifier: string; flags: number;
  to?: number; pkg?: number;                    // resolved target, if any
}
```

**Invariants** (checked by `validateGraph()` in tests and in the worker before upload):
1. `files[i].path` is strictly increasing; indices in edges, entry points, cycles, and diagnostics are valid.
2. No duplicate `[from, to]` pair in `edges` or `packageEdges`. A self-import `[i, i, …]` is allowed and also appears in `cycles` as `[i]`.
3. `TYPE_ONLY` only appears together with `STATIC` and/or `REEXPORT`, never with `DYNAMIC`, `REQUIRE`, or `SIDE_EFFECT`. When a type-only import and a value import connect the same pair, the merged edge drops `TYPE_ONLY` (§3.7).
4. Every file with `FileFlags.ENTRY` appears in `entryPoints`, and vice versa.
5. `summary` counts match the arrays.
6. Serializing the same graph twice gives byte-identical JSON (stable key order, no `undefined`) when `analyzedAt` is equal.

**Example** (trimmed):

```json
{
  "format": "repomind-graph", "version": 1,
  "engine": { "name": "@repomind/core", "version": "1.0.0", "compat": 1 },
  "source": { "kind": "github", "owner": "acme", "repo": "shop", "commitSha": "3f2c…", "ref": "main", "analyzedAt": "2027-01-10T09:12:44Z" },
  "summary": { "files": 3, "sourceFiles": 3, "edges": 2, "packages": 1, "cycles": 0, "entryPoints": 1, "loc": 120, "languages": { "tsx": 2, "ts": 1 }, "frameworks": ["next", "react"], "truncated": false },
  "files": [
    { "path": "src/app/page.tsx", "lang": "tsx", "kind": "source", "loc": 40, "bytes": 1200, "flags": 1 },
    { "path": "src/components/Cart.tsx", "lang": "tsx", "kind": "source", "loc": 60, "bytes": 1900, "flags": 0 },
    { "path": "src/lib/cart.ts", "lang": "ts", "kind": "source", "loc": 20, "bytes": 610, "flags": 0 }
  ],
  "packages": [{ "name": "react", "kind": "npm" }],
  "edges": [[0, 1, 1], [1, 2, 1]],
  "packageEdges": [[1, 0, 1]],
  "workspaces": [],
  "entryPoints": [{ "file": 0, "reasons": ["next-app"] }],
  "cycles": [],
  "diagnostics": { "unresolved": [], "skipped": [], "totals": {} }
}
```

**Size:** about 120 bytes per file and 12 bytes per edge before compression. 10,000 files and 40,000 edges is ~1.7 MB raw and ~250 KB gzipped.

---

## 3. Engine internals (`@repomind/core`)

### 3.1 Public API

```ts
export const ENGINE_COMPAT: number;            // bump when output changes for the same input

export interface AnalyzeOptions {
  root: string;                                // absolute path of the folder to analyze
  mode?: "hosted" | "local";                   // "local" adds importSites; default "local"
  config?: RepoMindConfig;                     // parsed .repomind.yml; auto-loaded from root if omitted
  limits?: Partial<Limits>;                    // §3.12
  source?: Omit<GraphSource, "analyzedAt" | "kind">;
  concurrency?: number;                        // parse workers; default max(1, availableParallelism() - 1)
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;          // throttled by the caller as needed
}
export interface Progress { step: "discovering" | "parsing" | "resolving" | "building"; done: number; total: number }
export interface AnalyzeResult { graph: RepoGraph; timings: Record<Progress["step"], number> }

export function analyze(options: AnalyzeOptions): Promise<AnalyzeResult>;
export function validateGraph(graph: unknown): RepoGraph;           // throws GraphValidationError
export function loadConfig(root: string): Promise<{ config: RepoMindConfig; diagnostics: ConfigDiagnostic[] }>;

// Queries (pure, over an index)
export function createIndex(graph: RepoGraph): GraphIndex;
export function neighbors(ix: GraphIndex, file: number, o: { direction: "out" | "in"; depth?: number; includeTypeOnly?: boolean }): number[][];
export function shortestPath(ix: GraphIndex, from: number, to: number, o?: { includeTypeOnly?: boolean }): number[] | null;
export function impact(ix: GraphIndex, files: number[]): { dependents: number[]; byDepth: number[][]; entryPoints: number[] };
export function diffGraphs(base: RepoGraph, head: RepoGraph, o?: DiffOptions): GraphDiff;      // §3.10
export function evaluateRules(graph: RepoGraph, rules: RulesConfig): Violation[];              // §12

// Incremental (local tools)
export interface LiveGraph {
  graph(): RepoGraph;
  update(changes: { changed?: string[]; added?: string[]; removed?: string[] }): Promise<void>;
  dispose(): void;
}
export function createLiveGraph(options: AnalyzeOptions): Promise<LiveGraph>;
```

**Language adapter interface** (internal; the stable shape new languages implement):

```ts
interface LanguageAdapter {
  id: "js" | "py";
  extensions: string[];                               // files this adapter parses
  detect(project: ProjectContext): boolean;           // any files of this language?
  extract(file: SourceFile): Extracted;               // pure, never throws: errors → diagnostics
  resolve(spec: RawImport, from: FileRef, project: ProjectContext): Resolution;
  entryPoints(project: ProjectContext, files: FileTable): Array<{ file: number; reason: EntryReason }>;
}
interface RawImport { specifier: string; flags: number; line: number; column: number; literal: boolean }
interface Extracted { imports: RawImport[]; onlyReexports: boolean; parseError?: string; loc: number }
type Resolution =
  | { kind: "file"; path: string }
  | { kind: "package"; name: string; pkgKind: PackageNode["kind"] }
  | { kind: "unresolved"; code: DiagnosticCode };
```

### 3.2 File discovery

1. Walk `root` breadth-first with `fs.opendir`, without following symlinks.
2. **Always ignored folders:** `.git`, `.hg`, `.svn`, `node_modules`, `bower_components`, `jspm_packages`, `vendor`, `dist`, `build`, `out`, `.next`, `.nuxt`, `.output`, `.svelte-kit`, `.astro`, `.turbo`, `.vercel`, `.netlify`, `.cache`, `.parcel-cache`, `.vite`, `coverage`, `.nyc_output`, `storybook-static`, `target`, `.venv`, `venv`, `__pycache__`, `.mypy_cache`, `.pytest_cache`, `.tox`, `.idea`, `.vscode`, `.yarn` (except `.yarn/releases`, which is also ignored), `.pnpm-store`.
3. Respect every `.gitignore` (nested), using the `ignore` package, and `analysis.exclude` globs from `.repomind.yml`.
4. Read `.gitattributes`: paths marked `linguist-generated` or `linguist-vendored` are kept as nodes but get `kind: "generated"`. Vendored paths are skipped (`code: VENDORED`).
5. Record every remaining file's path and size in a **file table**. Even unparsed files are kept so resolution can see assets and JSON.
6. **Binary detection:** a known binary extension, or a NUL byte in the first 8 KB, marks the file skipped (`BINARY`), unless an import resolves to it (then it becomes an `asset` node).
7. Stop at `limits.maxFiles` and set `truncated`.

### 3.3 Classification

| Kind | Rule (first match wins) |
|---|---|
| `generated` | `.gitattributes` `linguist-generated`; or the first 5 lines contain `@generated` or `DO NOT EDIT`; or the path matches `**/__generated__/**`, `**/*.generated.*`, `**/generated/**` |
| `types` | `**/*.d.ts`, `**/*.d.mts`, `**/*.d.cts` |
| `test` | `**/*.{test,spec}.*`, `**/__tests__/**`, `**/__mocks__/**`, and top-level or package-level `test/`, `tests/`, `e2e/`, `cypress/`, `playwright/` |
| `story` | `**/*.stories.*`, `**/*.story.*`, `.storybook/**` |
| `config` | At a workspace root or the repo root: `*.config.{js,cjs,mjs,ts,cts,mts}`, `.eslintrc.*`, `eslint.config.*`, `babel.config.*`, `jest.config.*`, `vitest.config.*`, `vite.config.*`, `next.config.*`, `tailwind.config.*`, `postcss.config.*`, `rollup.config.*`, `webpack.config.*`, `tsup.config.*`, `playwright.config.*`, `drizzle.config.*`, `prettier.config.*` |
| `asset` | Imported files that are not code: `.json`, `.css`, `.scss`, `.sass`, `.less`, images, fonts, `.svg`, `.md`/`.mdx` |
| `source` | Everything else a language adapter parses |

Languages by extension: `.ts .mts .cts` → `ts`; `.tsx` → `tsx`; `.js .mjs .cjs` → `js`; `.jsx` → `jsx`; `.json` → `json`; `.css .scss .sass .less` → `css`; `.py` → `py` (S16); other imported files → `asset`.

### 3.4 Project context

- **package.json files:** find every `package.json` outside ignored folders. The root package lists `workspaces` (an array, or `{ packages: [] }`). `pnpm-workspace.yaml` lists `packages`. Expand the globs to workspace folders. Workspace = `{ name, dir }` from each matching folder's `package.json`. A package with no `name` is not a workspace.
- **Frameworks:** detected from the dependencies of each workspace's `package.json`:

| Dependency | Framework id |
|---|---|
| `next` | `next` |
| `vite` | `vite` |
| `react`, `react-dom` | `react` |
| `react-router`, `@remix-run/*` | `react-router` |
| `astro` | `astro` |
| `expo`, `expo-router` | `expo` |
| `express`, `fastify`, `hono`, `@nestjs/core` | Same name, without the scope |
| `vue`, `svelte` | Same name (detection only in v1) |

- **tsconfig/jsconfig:** collect all `tsconfig*.json` and `jsconfig.json` files. For each, follow `extends` (relative paths, and package paths when they resolve inside the repo; otherwise ignore with diagnostic `TSCONFIG_EXTENDS_MISSING`). Keep `compilerOptions.baseUrl`, `paths`, `rootDirs`, and `allowJs`. The **nearest config** for a file is the closest `tsconfig.json` (then `jsconfig.json`) in its folder or a parent folder whose `include`/`files` cover the file. If none matches, use the nearest config anyway.
- **Analysis hints from `.repomind.yml`:** `analysis.aliases`, `analysis.exclude`, `analysis.entryPoints` (§12).

### 3.5 JS/TS import extraction (oxc-parser)

Parse each source file with `oxc-parser` (`parseSync(filename, text)`, with the language inferred from the extension and JSX enabled for `.jsx`/`.tsx`/`.js`). Use the parser's module record for ES modules and walk the AST for CommonJS and TypeScript-only forms. **Check the exact result shape against the installed oxc version; it changes between releases.**

| Syntax | Recorded as |
|---|---|
| `import x from "a"`, `import { y } from "a"`, `import * as z from "a"` | `STATIC` |
| `import type { T } from "a"`, `import { type T } from "a"` (all named imports are types) | `STATIC` + `TYPE_ONLY` |
| `import "a"` | `STATIC` + `SIDE_EFFECT` |
| `export { x } from "a"`, `export * from "a"`, `export * as ns from "a"` | `STATIC` + `REEXPORT` |
| `export type { T } from "a"` | `REEXPORT` + `TYPE_ONLY` |
| `import("a")`, ``import(`a`)`` (no expressions) | `DYNAMIC` |
| `import(expr)` | Diagnostic `DYNAMIC_EXPRESSION`, no edge |
| `require("a")`, `require.resolve("a")` | `REQUIRE` |
| `import x = require("a")` | `REQUIRE` |
| `/// <reference path="./a.d.ts" />` | `STATIC` + `TYPE_ONLY` |
| `import.meta.glob(...)`, `require.context(...)` | Diagnostic `UNSUPPORTED_PATTERN`, no edge |
| JSX, decorators, top-level await | Parsed normally |

- `loc` = number of lines in the file.
- `onlyReexports` = the file's top-level statements are only re-exports (and type-only imports or exports). This marks barrels.
- A parse error keeps whatever imports were recovered and sets `PARSE_ERROR`.
- Files larger than `limits.maxParseBytes` are not parsed (`TOO_LARGE`).

### 3.6 Resolution algorithm (JS/TS)

```
resolve(specifier, fromFile):
  1. node built-ins: "node:*" or a name in NODE_BUILTINS        → package(builtin, "node:" + bare name)
  2. "http:", "https:", "data:", "npm:", "jsr:" prefixes        → package(url, specifier)
  3. relative ("./", "../") or root-absolute ("/")              → resolveFile(join(dir(fromFile), specifier))
  4. cfg = nearestTsconfig(fromFile)
     a. cfg.paths: the longest matching pattern wins; try each target in order → resolveFile(target)
     b. cfg.baseUrl: resolveFile(join(baseUrl, specifier)); only accept a hit
  5. .repomind.yml analysis.aliases: the longest matching key   → resolveFile(aliasTarget + rest)
  6. name = packageName(specifier)        // "@scope/pkg" or "pkg"
     if workspaces has name               → resolveWorkspace(ws, subpath)
  7. otherwise                            → package(npm, name)

resolveFile(base):                         // oxc-resolver over the real files, with node_modules lookup disabled
  try in order: base exactly; base + [.ts, .tsx, .mts, .cts, .d.ts, .js, .jsx, .mjs, .cjs, .json];
                base/index + the same extensions; base/package.json "exports"/"main"
  extensionAlias: ".js" → [".ts", ".tsx", ".js"], ".mjs" → [".mts", ".mjs"], ".cjs" → [".cts", ".cjs"]
  found and inside root                    → file(path)
  otherwise                                → unresolved(UNRESOLVED_RELATIVE or UNRESOLVED_ALIAS)

resolveWorkspace(ws, subpath):
  read ws/package.json; choose a target in this order:
    "exports" (conditions: "source", "development", "import", "require", "types", "default"),
    then "source", "module", "main", "types"
  if the target file is missing (built output is not in the repo), try in order:
    replace a leading dist/ | build/ | lib/ | out/ | esm/ | cjs/ with src/,
    swap .js/.mjs/.cjs/.d.ts for .ts/.tsx, then the original folder
  then ws/src/index.*, then ws/index.*
  → file(path) or unresolved(UNRESOLVED_WORKSPACE)
```

- **Configure `oxc-resolver`** with the extensions above, `extensionAlias`, `conditionNames` `["source", "import", "require", "node", "types", "default"]`, the nearest tsconfig (`tsconfig: { configFile, references: "auto" }`), and **no `node_modules` lookup** (there is none in a tarball). Steps 1, 2, 5, 6, and 7 are ours.
- **Resolution cache:** key `(fromDir, specifier, tsconfigPath)`.
- **Accuracy oracle (benchmark, RM-0211):** for every import in the benchmark repos, compare our result with `ts.resolveModuleName` from the TypeScript compiler, using the same tsconfig, workspace symlinks simulated through `paths`, and node_modules stubbed. Report agreement on imports the oracle can resolve inside the repo. **Target ≥ 99%.** Every disagreement is reviewed and either fixed or documented in `packages/core/docs/resolution.md`.

### 3.7 Graph building

1. Files = all `source`, `test`, `story`, `config`, `types`, and `generated` files of supported languages, plus every non-code file that some import resolved to (`asset`).
2. For each `(from, target)` pair, OR the kind flags of all imports between them. `TYPE_ONLY` survives only if every import between the pair was type-only.
3. Package edges are built the same way for `(from, package)`.
4. Sort everything (§2 invariants), compute `summary`, and attach diagnostics (cap the lists at 2,000 and keep full counts in `totals`).

### 3.8 Metrics and algorithms

| Metric | Algorithm | Complexity |
|---|---|---|
| Fan-in / fan-out | Count from edges in `createIndex` (not stored in the artifact) | O(E) |
| Cycles | **Tarjan's strongly connected components**, iterative with an explicit stack (no recursion limits); keep components of size ≥ 2 and self-loops; ignore type-only edges unless `includeTypeOnly` | O(V + E) |
| Entry points | Framework rules (table below) + `package.json` fields + config entries; fallback `no-dependents` (source files with fan-in 0 that are not tests, stories, config, types, or generated, at most 50) only when no other rule found anything for the workspace | O(V) |
| Orphans | `kind = source`, fan-in 0 and fan-out 0, not an entry point | O(V) |
| Barrels | File named `index.*` with `onlyReexports` | O(V) |
| Hotspots (viewer and API) | Top 10 by fan-in among `source` files (excluding barrels) | O(V log V) |

| Framework | Entry-point files (relative to the workspace) |
|---|---|
| Next.js App Router | `{src/,}app/**/{page,layout,template,loading,error,not-found,global-error,default,route}.{js,jsx,ts,tsx}`, plus `opengraph-image`, `icon`, `sitemap`, `robots`, `manifest` route files |
| Next.js Pages Router | `{src/,}pages/**/*.{js,jsx,ts,tsx}` except `pages/api/**`, which is also an entry with the same reason |
| Next.js root files | `{src/,}middleware.*`, `{src/,}proxy.*`, `{src/,}instrumentation*.*` |
| Vite | `<script type="module" src="…">` in `index.html` at the workspace root |
| React Router / Remix | `app/root.*`, `app/routes/**`, `app/entry.{client,server}.*` |
| Astro | `src/pages/**` |
| Expo Router | `app/**` route files |
| package.json | `main`, `module`, `bin` (string or object), `exports` targets, resolved with the workspace rules in §3.6 |

### 3.9 Queries

- `createIndex(graph)`: out-adjacency and in-adjacency as compressed sparse rows (`Uint32Array` offsets and targets), a `path → index` map, and fan-in/fan-out arrays. Built in O(V + E).
- `neighbors(file, { direction, depth })`: BFS by layer, at most depth 5; returns the files at each depth.
- `shortestPath(from, to)`: BFS over out-edges (from depends on … depends on to); returns the chain or `null`.
- `impact(files)`: reverse BFS over in-edges from all given files; returns all dependents by depth plus which of them are entry points.
- All queries skip type-only edges when `includeTypeOnly: false`. The default is `true` for the viewer and `false` for impact in PR comments, because types don't break at runtime.

### 3.10 Diff

```ts
interface GraphDiff {
  files: { added: string[]; removed: string[] };
  edges: { added: Array<[string, string, number]>; removed: Array<[string, string, number]> };  // [fromPath, toPath, flags]
  packages: { added: string[]; removed: string[]; newUses: Array<[string, string]> };          // [fromPath, package]
  cycles: { added: string[][]; resolved: string[][] };                                          // member paths, sorted
  fanInJumps: Array<{ path: string; before: number; after: number }>;
  areas: string[];                    // touched areas (below)
  changedFiles?: string[];            // supplied by the caller (PR file list), not computed
  impact?: { dependents: number; entryPoints: string[] };
}
```

- Edges are compared by `fromPath + "\0" + toPath`. Type-only edges are included but flagged, and PR comments count them separately.
- A cycle key is its sorted member paths joined by `\0`. A cycle that grows or shrinks counts as one added plus one resolved.
- **Fan-in jump:** a file in both graphs whose fan-in rose by at least `max(10, 0.5 × before)`.
- **Area:** in a monorepo, the workspace folder (`packages/ui`). Otherwise the first two path segments (`src/components`), or the first segment for files at depth 1. Areas come from changed files and from endpoints of added or removed edges.

### 3.11 Determinism and compat

- Sort all inputs (file lists, glob results, `package.json` keys that affect output) before use. Never depend on filesystem order, hash map order, or thread completion order.
- **Bump `ENGINE_COMPAT`** in the same PR as any change that can alter output for the same input: a resolution change, a classification change, a new flag, or an entry-point rule. CI compares the benchmark golden summaries (RM-0211). A change in golden output without a compat bump fails the build.

### 3.12 Limits and diagnostic codes

| Limit | Default (local) | Hosted (05 §9.6) |
|---|---|---|
| `maxFiles` (files seen in discovery) | 500,000 | 50,000 |
| `maxSourceFiles` (parsed) | 200,000 | 20,000 |
| `maxParseBytes` (per file) | 2 MB | 1 MB |
| `maxImportsPerFile` | 5,000 | 2,000 |
| `timeoutMs` (whole analysis) | none | 180,000 |

| Diagnostic code | Meaning |
|---|---|
| `PARSE_ERROR` | Syntax error; edges may be partial |
| `FILE_TOO_LARGE` | Over `maxParseBytes`; not parsed |
| `BINARY` | Binary file skipped |
| `VENDORED` | `linguist-vendored`; skipped |
| `UNRESOLVED_RELATIVE` | A relative import points to a file that doesn't exist |
| `UNRESOLVED_ALIAS` | A tsconfig path or config alias matched, but no file exists |
| `UNRESOLVED_WORKSPACE` | A workspace package's entry couldn't be mapped to a source file |
| `DYNAMIC_EXPRESSION` | `import(expr)` with a non-literal |
| `UNSUPPORTED_PATTERN` | `import.meta.glob`, `require.context` |
| `TSCONFIG_EXTENDS_MISSING` | `extends` target not in the repo |
| `CONFIG_INVALID` | `.repomind.yml` failed validation (with line number) |
| `LIMIT_FILES`, `LIMIT_SOURCE_FILES`, `LIMIT_IMPORTS` | A limit was reached |

---

## 4. Layout and rendering

### 4.1 Aggregation (`@repomind/layout`)

Input: a graph, an index, and a view state `{ expanded: Set<dirPath>, focus?, depth, hide: HideOptions, mode: "overview" | "focus" | "diff" }`. Output: a `VisibleGraph` with nodes (groups, files, packages) and aggregated edges with `count` and the union of flags.

1. Build a folder tree from file paths (only folders that contain visible files).
2. **Initial depth:** choose the deepest folder level whose number of visible items is at most 60. Folders with a single child folder are merged into one box (`src/app` instead of `src` → `app`).
3. A file is visible if all its ancestor folders are expanded, it isn't hidden by filters, and (in focus mode) it is within `depth` of the focus.
4. Each edge is lifted to the nearest visible ancestor of each end. Edges inside the same visible node are dropped. Lifted edges between the same two visible nodes merge into one, with `count`.
5. Packages are one "Packages" group unless expanded; then the top 30 packages by number of importing files are shown and the rest become "+N more".
6. Hard cap: 600 visible nodes. Past it, collapse the expanded folder with the most visible descendants and repeat. Report what was collapsed.

### 4.2 ELK layout

- `elkjs` `layered` algorithm. Options:
  - `elk.direction: RIGHT`, or `DOWN` when the user toggles direction;
  - `elk.hierarchyHandling: INCLUDE_CHILDREN`;
  - `elk.layered.spacing.nodeNodeBetweenLayers: 64`, `elk.spacing.nodeNode: 24`;
  - `elk.edgeRouting: ORTHOGONAL`;
  - `elk.layered.crossingMinimization.strategy: LAYER_SWEEP`.
- Node sizes come from the design system: files 180 × 44, collapsed folders measured from their label (min 160 × 56), packages 140 × 28.
- **Input is sorted by id** so the same visible graph always gets the same layout.
- In the browser it runs in a Web Worker (`elk-worker`); in Node (embeds) it runs in-process. Layouts are cached by a hash of the visible-graph structure.
- Budget: ≤ 500 ms for 300 nodes on a mid-range laptop; embeds ≤ 150 ms for 40 nodes.

### 4.3 SVG renderer (`@repomind/render`)

- `renderSvg(layout, { theme: "light" | "dark" | "auto", width, title, footer })` returns a string.
- All text goes through XML escaping (`& < > " '`). Labels are truncated in the middle to fit the box. There is no `<script>`, no `foreignObject`, and no external references.
- Colors come from the token values in 02 §15, embedded as CSS variables in a `<style>` block. `auto` adds `@media (prefers-color-scheme: dark)` overrides.
- System font stacks (02 §4). The output is minified. Typical repo at 40 boxes: ≤ 60 KB.
- `renderPng(svg, { width })` uses `@resvg/resvg-js` with bundled Inter files for consistent text.

### 4.4 Mermaid (PR comments and exports)

- `renderMermaid(visible, { direction: "LR", highlight })` emits `flowchart LR`.
- Node ids are `n0`, `n1`, …; labels are quoted and escaped (`"` → `#quot;`, and characters outside `[\w ./@-]` become entities).
- Styles use `classDef added fill:#E7F4EC,stroke:#2F8F5B`, `classDef cycle stroke:#C23B3B,stroke-width:2px`, `classDef changed stroke:#B7791F`. Added edges are styled with `linkStyle N stroke:#2F8F5B,stroke-width:2px`.
- At most 25 nodes. Past that, render only the areas plus new-edge endpoints, and say "Diagram trimmed to 25 nodes" in the comment.
- Tests parse the output with Mermaid's parser so GitHub always renders it.

### 4.5 Badges

- `renderBadge({ label: "repomind", value, color })`: a 20 px-tall flat badge.
- Text widths are measured with a precomputed width table for 11 px Verdana (as shields.io does).
- Metrics:
  - `files` → "2.4k files";
  - `cycles` → "0 cycles" (success) or "3 cycles" (warning);
  - `packages` → "312 packages";
  - `map` → "view map" (accent).

### 4.6 DOT

`renderDot(visible)` emits Graphviz `digraph` with `rankdir=LR`, clusters for expanded folders, and quoted, escaped ids.

---

## 5. Database schema

Postgres on Supabase, accessed only from the server with Drizzle (`packages/db`). Migrations live in `packages/db/migrations`; they are never edited after they reach production.

**RLS is enabled on every table with no policies.** Only the server (service connection) can read or write; the browser never talks to Postgres. Each table below names the ticket that creates it.

```sql
create extension if not exists pgcrypto;

-- RM-0402 -------------------------------------------------------------

create table users (
  id               uuid primary key default gen_random_uuid(),
  github_user_id   bigint not null unique,
  login            text   not null,
  name             text,
  avatar_url       text,
  email            text,                      -- may be null (hidden on GitHub)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_seen_at     timestamptz,
  deleted_at       timestamptz                -- set on delete request; hard-deleted by the purge job
);
create index users_login_lower_idx on users (lower(login));

create table user_github_tokens (
  user_id                    uuid primary key references users(id) on delete cascade,
  access_token_ciphertext    text not null,   -- AES-256-GCM (secretBox)
  access_token_expires_at    timestamptz,
  refresh_token_ciphertext   text,
  refresh_token_expires_at   timestamptz,
  updated_at                 timestamptz not null default now()
);

create table repositories (
  id                   uuid primary key default gen_random_uuid(),
  github_repo_id       bigint unique,          -- null until metadata is fetched
  owner                text not null,
  name                 text not null,
  full_name_lower      text generated always as (lower(owner || '/' || name)) stored,
  is_private           boolean not null default false,
  default_branch       text,
  description          text,
  stars                integer,
  primary_language     text,
  topics               text[] not null default '{}',
  archived             boolean not null default false,
  pushed_at            timestamptz,
  head_sha             text check (head_sha ~ '^[0-9a-f]{40}$'),
  head_checked_at      timestamptz,
  metadata_etag        text,
  metadata_synced_at   timestamptz,
  featured_rank        integer,                -- not null = featured; lower = more prominent
  latest_snapshot_id   uuid,                   -- FK added below
  blocked_reason       text,                   -- deny list (abuse, takedown)
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create unique index repositories_full_name_lower_key on repositories (full_name_lower);
create index repositories_featured_idx on repositories (featured_rank) where featured_rank is not null;

create table repository_refs (
  repository_id  uuid not null references repositories(id) on delete cascade,
  ref            text not null,                -- "HEAD", "main", "refs/tags/v1.2.0"
  commit_sha     text not null check (commit_sha ~ '^[0-9a-f]{40}$'),
  resolved_at    timestamptz not null default now(),
  primary key (repository_id, ref)
);

create table snapshots (
  id               uuid primary key default gen_random_uuid(),
  repository_id    uuid not null references repositories(id) on delete cascade,
  commit_sha       text not null check (commit_sha ~ '^[0-9a-f]{40}$'),
  engine_compat    integer not null,
  engine_version   text,                        -- package version that produced it
  status           text not null default 'queued'
                   check (status in ('queued', 'running', 'ready', 'failed')),
  error_code       text,
  error_message    text,                        -- safe to show users
  stats            jsonb,                       -- GraphSummary + top hotspots + entry points (for SEO and lists)
  rules_summary    jsonb,                       -- S12: { errors, warnings, configValid }
  artifact_key     text,
  artifact_bytes   integer,
  artifact_sha256  text,
  commit_date      timestamptz,
  pinned           boolean not null default false,   -- kept by retention (featured, tours, PR references)
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (repository_id, commit_sha, engine_compat)
);
create index snapshots_repo_ready_idx on snapshots (repository_id, finished_at desc) where status = 'ready';
alter table repositories
  add constraint repositories_latest_snapshot_fk
  foreign key (latest_snapshot_id) references snapshots(id) on delete set null;

create table jobs (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('snapshot', 'pr_review', 'repo_sync', 'featured_refresh',
                                              'cleanup', 'installation_purge', 'user_purge', 'digest')),
  status        text not null default 'queued'
                check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  priority      smallint not null default 0,
  payload       jsonb not null,
  dedupe_key    text,
  attempts      smallint not null default 0,
  max_attempts  smallint not null default 3,
  run_after     timestamptz not null default now(),
  locked_by     text,
  locked_at     timestamptz,
  heartbeat_at  timestamptz,
  progress      jsonb,
  result        jsonb,
  error_code    text,
  last_error    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create unique index jobs_dedupe_active_key on jobs (dedupe_key) where status in ('queued', 'running');
create index jobs_claim_idx on jobs (priority desc, run_after, created_at) where status = 'queued';
create index jobs_running_heartbeat_idx on jobs (heartbeat_at) where status = 'running';
create index jobs_finished_idx on jobs (finished_at) where status in ('succeeded', 'failed', 'cancelled');

create table worker_heartbeats (           -- created by RM-0501
  worker_id      text primary key,
  version        text not null,
  started_at     timestamptz not null,
  last_seen_at   timestamptz not null default now(),
  running_jobs   smallint not null default 0
);

create table webhook_deliveries (
  delivery_id      text primary key,             -- X-GitHub-Delivery
  event            text not null,
  action           text,
  installation_id  bigint,
  status           text not null check (status in ('received', 'processed', 'ignored', 'failed')),
  error            text,
  received_at      timestamptz not null default now(),
  processed_at     timestamptz
);
create index webhook_deliveries_received_idx on webhook_deliveries (received_at);

create table github_installations (
  id                    bigint primary key,       -- GitHub installation id
  account_id            bigint not null,
  account_login         text not null,
  account_type          text not null check (account_type in ('User', 'Organization')),
  repository_selection  text not null check (repository_selection in ('all', 'selected')),
  permissions           jsonb not null default '{}',
  events                jsonb not null default '[]',
  suspended_at          timestamptz,
  deleted_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table installation_repositories (
  installation_id  bigint not null references github_installations(id) on delete cascade,
  repository_id    uuid   not null references repositories(id) on delete cascade,
  added_at         timestamptz not null default now(),
  removed_at       timestamptz,
  primary key (installation_id, repository_id)
);
create index installation_repositories_repo_idx on installation_repositories (repository_id) where removed_at is null;

create table user_installations (
  user_id          uuid   not null references users(id) on delete cascade,
  installation_id  bigint not null references github_installations(id) on delete cascade,
  linked_at        timestamptz not null default now(),
  primary key (user_id, installation_id)
);

create table audit_log (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references users(id) on delete set null,
  action         text not null,                  -- e.g. 'account.delete_requested', 'repo_settings.updated'
  target_type    text,
  target_id      text,
  meta           jsonb not null default '{}',
  created_at     timestamptz not null default now()
);
create index audit_log_created_idx on audit_log (created_at);

-- RM-1009 / RM-1006 ---------------------------------------------------

create table repo_settings (
  repository_id  uuid primary key references repositories(id) on delete cascade,
  pr_comments    text not null default 'on_change' check (pr_comments in ('off', 'on_change', 'always')),
  check_runs     boolean not null default true,
  include_drafts boolean not null default false,
  updated_by     uuid references users(id) on delete set null,
  updated_at     timestamptz not null default now()
);

create table pr_reviews (
  id              uuid primary key default gen_random_uuid(),
  repository_id   uuid not null references repositories(id) on delete cascade,
  pr_number       integer not null,
  head_sha        text not null,
  base_sha        text not null,
  merge_base_sha  text,
  status          text not null check (status in ('queued', 'running', 'posted', 'skipped', 'failed')),
  skip_reason     text,                         -- 'draft', 'comments_off', 'no_changes', 'too_large', 'unsupported'
  summary         jsonb,                        -- counts from GraphDiff
  check_run_id    bigint,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (repository_id, pr_number, head_sha)
);

create table pr_comments (                       -- one sticky comment per PR
  repository_id     uuid not null references repositories(id) on delete cascade,
  pr_number         integer not null,
  comment_id        bigint,
  last_head_sha     text,
  deleted_by_user   boolean not null default false,   -- never re-post if true
  updated_at        timestamptz not null default now(),
  primary key (repository_id, pr_number)
);

-- RM-1501 – RM-1504 -----------------------------------------------------

create table follows (
  user_id        uuid not null references users(id) on delete cascade,
  repository_id  uuid not null references repositories(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (user_id, repository_id)
);
create index follows_repository_idx on follows (repository_id);

create table notification_prefs (
  user_id            uuid primary key references users(id) on delete cascade,
  weekly_digest      boolean not null default true,
  email              text,                       -- override; else users.email
  unsubscribe_token  text not null unique default encode(gen_random_bytes(24), 'hex'),
  last_digest_at     timestamptz,
  updated_at         timestamptz not null default now()
);

create table email_log (
  id                   bigint generated always as identity primary key,
  user_id              uuid references users(id) on delete cascade,
  kind                 text not null,            -- 'digest'
  period_key           text not null,            -- e.g. '2027-W07'
  provider_message_id  text,
  sent_at              timestamptz not null default now(),
  unique (user_id, kind, period_key)
);

create table tours (
  id              uuid primary key default gen_random_uuid(),
  repository_id   uuid not null references repositories(id) on delete cascade,
  owner_user_id   uuid not null references users(id) on delete cascade,
  slug            text not null check (slug ~ '^[a-z0-9-]{3,60}$'),
  title           text not null check (char_length(title) <= 120),
  description     text check (char_length(description) <= 2000),
  commit_sha      text,                          -- pinned commit, or null for "latest"
  steps           jsonb not null,                -- [{ focus, path?, expanded[], note }] ≤ 30 steps
  visibility      text not null default 'unlisted' check (visibility in ('public', 'unlisted')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (repository_id, slug)
);
```

An `updated_at` trigger (`set_updated_at()`) is attached to every table that has the column.

### 5.1 Retention

| Data | Kept | Removed by |
|---|---|---|
| Snapshots of a repo | The latest 5 ready snapshots per repo plus all `pinned`; failed ones for 30 days | `cleanup` job (daily) |
| Artifacts | As long as their snapshot exists | `cleanup` deletes the object, then the row |
| Jobs | 30 days after finishing | `cleanup` |
| Webhook deliveries | 30 days | `cleanup` |
| Audit log | 1 year | `cleanup` |
| Users who asked to be deleted | Purged 30 days after `deleted_at` (sooner on request) | `user_purge` job |
| Private-repo data after uninstall | Removed within 24 hours | `installation_purge` job |

---

## 6. Job queue

### 6.1 Operations (in `packages/db/src/queue.ts`)

```sql
-- enqueue (dedupe-aware): returns the active job if one exists
insert into jobs (kind, priority, payload, dedupe_key, run_after, max_attempts)
values ($1, $2, $3, $4, coalesce($5, now()), coalesce($6, 3))
on conflict (dedupe_key) where status in ('queued', 'running') do update set priority = greatest(jobs.priority, excluded.priority)
returning *;
-- then: select pg_notify('jobs', $1);

-- claim one job of the given kinds
with next as (
  select id from jobs
  where status = 'queued' and run_after <= now() and kind = any($2)
  order by priority desc, run_after, created_at
  for update skip locked
  limit 1
)
update jobs j set status = 'running', locked_by = $1, locked_at = now(), heartbeat_at = now(), attempts = j.attempts + 1
from next where j.id = next.id
returning j.*;

-- heartbeat (every 10 s per running job), optionally with progress
update jobs set heartbeat_at = now(), progress = coalesce($3, progress) where id = $1 and locked_by = $2;

-- complete
update jobs set status = 'succeeded', result = $3, finished_at = now(), locked_by = null where id = $1 and locked_by = $2;

-- fail (retryable): back off 30 s × 2^(attempts − 1) while attempts < max_attempts
update jobs set
  status      = case when attempts < max_attempts then 'queued' else 'failed' end,
  run_after   = now() + (interval '30 seconds' * power(2, attempts - 1)),
  error_code  = $3, last_error = $4, locked_by = null,
  finished_at = case when attempts < max_attempts then null else now() end
where id = $1 and locked_by = $2;

-- requeue stale (every 30 s by any worker)
update jobs set
  status = case when attempts < max_attempts then 'queued' else 'failed' end,
  error_code = case when attempts < max_attempts then error_code else 'WORKER_LOST' end,
  locked_by = null,
  finished_at = case when attempts < max_attempts then null else now() end
where status = 'running' and heartbeat_at < now() - interval '2 minutes';
```

Permanent errors call a `failNow()` variant that sets `failed` regardless of attempts.

### 6.2 Job kinds and payloads

| Kind | Payload (zod) | Dedupe key | Max attempts |
|---|---|---|---|
| `snapshot` | `{ repositoryId, snapshotId, commitSha, reason: "view" \| "api" \| "embed" \| "push" \| "pr" \| "featured" \| "recompute", installationId?, requestedByUserId? }` | `snapshot:{snapshotId}` | 3 |
| `pr_review` | `{ repositoryId, installationId, prNumber, headSha, baseSha }` | `pr:{repositoryId}:{prNumber}:{headSha}` | 3 |
| `repo_sync` | `{ repositoryId, installationId? }` | `sync:{repositoryId}` | 3 |
| `featured_refresh` | `{ week: "2027-W07" }` | `featured:{week}` | 1 |
| `cleanup` | `{ day: "2027-02-14" }` | `cleanup:{day}` | 1 |
| `installation_purge` | `{ installationId }` | `ipurge:{installationId}` | 5 |
| `user_purge` | `{ userId }` | `upurge:{userId}` | 5 |
| `digest` | `{ userId, periodKey }` | `digest:{userId}:{periodKey}` | 3 |

### 6.3 Priorities

| Priority | Used for |
|---|---|
| 100 | Snapshot someone is waiting for on a page or the API |
| 80 | PR review, and the snapshots it needs |
| 60 | Default-branch push; repos just added to an installation |
| 40 | Embed freshness refresh |
| 20 | Featured precompute; compat recompute |
| 10 | Maintenance (cleanup, purge, digest) |

`enqueue` raises the priority of an existing duplicate job if a more urgent request arrives (a page view of a repo that was queued for embed refresh).

### 6.4 Wake-up

The worker holds one direct (session) connection with `LISTEN jobs`. On a notification, or every 5 s, each free slot calls `claim`. The web app uses the pooled (transaction-mode) connection and just inserts and notifies.

---

## 7. Worker pipeline (`apps/worker`)

### 7.1 Process model

- One Node process with `WORKER_CONCURRENCY` slots (default 2). Each slot loops: claim → handle → finish.
- On `SIGTERM`: stop claiming, give running jobs 30 s to finish, then release them (`status = 'queued'`, `locked_by = null`) and exit.
- Heartbeat row in `worker_heartbeats` every 10 s; a tiny HTTP server on `127.0.0.1:8081/healthz` for the container health check.
- A scheduler inside the worker (one leader, chosen with `pg_try_advisory_lock`) enqueues periodic jobs (08 §9).

### 7.2 `snapshot` handler

| Step | What | Timeout | Error code on failure |
|---|---|---|---|
| 1 | Mark the snapshot `running`; skip if it is already `ready` | — | — |
| 2 | Load the repository; if private, get an installation token for `installationId` | 10 s | `REPO_PRIVATE` (no installation) |
| 3 | Download the tarball for `commitSha` (codeload for public, the API tarball for private), streaming to `WORK_DIR/{jobId}/src.tgz` with a byte counter | 60 s | `REPO_TOO_LARGE` (> 200 MB), `REPO_NOT_FOUND`, `UPSTREAM_UNAVAILABLE` |
| 4 | Extract with `tar` in strict mode and an entry filter (§7.4) | 60 s | `REPO_TOO_LARGE` (file or byte limits) |
| 5 | Fork the analyzer child (`node --max-old-space-size=2048 analyzer.js`), passing root, limits, and source; relay progress messages to `jobs.progress` (at most every 500 ms) | 180 s, then SIGKILL | `ANALYSIS_TIMEOUT`, `ANALYSIS_FAILED`, `LANGUAGE_UNSUPPORTED`, `REPO_EMPTY` |
| 6 | Validate the graph (`validateGraph`), gzip it (level 9), compute sha256 | — | `ANALYSIS_FAILED` |
| 7 | Upload to storage (§8), with 3 retries | 30 s each | `UPSTREAM_UNAVAILABLE` |
| 8 | In one transaction: snapshot `ready` with stats and artifact fields; move `latest_snapshot_id` if allowed (04 §6); complete the job | — | — |
| 9 | `POST {SITE_URL}/api/internal/revalidate` with `INTERNAL_API_SECRET` and `{ repositoryId }` | 5 s | Logged only |
| 10 | Always: `rm -rf WORK_DIR/{jobId}` | — | — |

**Analyzer child protocol** (newline-delimited JSON over IPC):

```ts
type ChildMessage =
  | { type: "progress"; step: string; done: number; total: number }
  | { type: "result"; graphPath: string; summary: GraphSummary }    // graph written to disk, not sent over IPC
  | { type: "error"; code: string; message: string };
```

`LANGUAGE_UNSUPPORTED` happens when no adapter detects any supported files. `REPO_EMPTY` happens when the tarball has no files.

### 7.3 `pr_review` handler

1. Load settings. If comments are off and check runs are off, record `skipped`.
2. Create a check run "RepoMind" (`in_progress`) if check runs are on.
3. `GET /repos/{o}/{r}/compare/{baseSha}...{headSha}` → `merge_base_commit.sha` plus the changed files (if more than 300 files, page through `pulls/{n}/files`, up to 3,000).
4. Ensure snapshots for the merge base and the head. If they are missing, run the snapshot handler inline in this slot, so a PR never waits behind the queue twice.
5. If either is too large or unsupported: neutral check; post the one-time explanation comment (if comments are on and not already posted).
6. `diffGraphs(mergeBase, head)` + `changedFiles` + `impact(changed files ∩ head files, includeTypeOnly: false)` + rules (S12).
7. Decide whether to comment: `always`, or `on_change` with any structural change. If the comment would be "no changes" and a sticky comment already exists, edit it to "No structural changes since the last update" rather than deleting it.
8. Create or update the sticky comment (§11.3). A 404 on update means the user deleted it: set `deleted_by_user` and don't post again.
9. Complete the check run: `failure` if there are new `error`-severity violations, otherwise `success`.
10. Upsert the `pr_reviews` row with the summary.

### 7.4 Tar entry filter

Reject or skip an entry when any of these is true:
- the type is a symlink, hard link, character device, block device, or FIFO;
- the path (after stripping the first segment, `owner-repo-sha/`) is absolute, contains `..`, contains a NUL byte, or is longer than 1,024 bytes;
- any path segment is an always-ignored folder (§3.2);
- the file size is over 5 MB (it is recorded as skipped);
- the running count passes 50,000 files or 1 GB extracted → stop with `REPO_TOO_LARGE`.

Use `tar.x({ cwd, strict: true, filter, onwarn })` from the `tar` package. **Never** use system `tar`.

---

## 8. Artifact storage (`@repomind/storage`)

### 8.1 Buckets and keys

| Bucket | Access | Key |
|---|---|---|
| `repomind-public` | Public read through the custom domain `cdn.repomind.dev` | `g/{compat}/{githubRepoId}/{commitSha}.json` |
| `repomind-private` | No public access; signed GET URLs valid for 60 s | `g/{compat}/{githubRepoId}/{commitSha}.json` |

If a repository has no GitHub id yet, use `r{repositoryUuid}` in place of the GitHub id.

### 8.2 Object headers

- `Content-Type: application/json`, `Content-Encoding: gzip`, `Cache-Control: public, max-age=31536000, immutable` (public bucket only).
- Custom metadata: `engine-version`, `sha256`.
- **Verify in RM-0406** that R2 with a custom domain serves stored `Content-Encoding: gzip` unchanged. If not, store plain JSON and let Cloudflare compress at the edge.
- CORS on the public bucket: `GET` from any origin (the graph is public data). This lets the CLI viewer and the extension load maps too.

### 8.3 Interface

```ts
interface ArtifactStore {
  putGraph(key: string, gz: Buffer, o: { visibility: "public" | "private"; sha256: string }): Promise<void>;
  getGraph(key: string, visibility: "public" | "private"): Promise<RepoGraph>;   // server-side (embeds, files API)
  publicUrl(key: string): string;                                                // https://cdn.repomind.dev/…
  signedUrl(key: string, ttlSeconds?: number): Promise<string>;                  // private bucket
  delete(key: string, visibility: "public" | "private"): Promise<void>;
}
```

It uses `@aws-sdk/client-s3` with the R2 endpoint `https://{accountId}.r2.cloudflarestorage.com`. Integration tests run against MinIO in CI.

---

## 9. HTTP API v1

### 9.1 Conventions

- Base path `/api/v1`. JSON in and out. Every response uses the envelope from the old `STANDARDS.md`:
  - success: `{ "success": true, "data": … }`
  - error: `{ "success": false, "error": { "code": "REPO_NOT_FOUND", "message": "…" } }`
- Validate all input with zod; unknown fields are rejected with `INVALID_INPUT`.
- Auth: the NextAuth session cookie. Public endpoints need none.
- Rate-limit headers on limited endpoints: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds), plus `Retry-After` on 429.
- `owner` and `repo` path params must match GitHub's rules: owner `^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$`, repo `^[A-Za-z0-9._-]{1,100}$`, and never `.` or `..`.

### 9.2 Endpoints

| Method and path | Auth | Purpose | Success |
|---|---|---|---|
| `GET /api/v1/repos/{owner}/{repo}?ref=` | Public (private repos: member) | Repository, resolved commit, snapshot for that commit, latest ready snapshot, active job | 200 |
| `POST /api/v1/repos/{owner}/{repo}/snapshots` `{ ref? }` | Public, rate-limited | `ensureSnapshot` | 200 if ready, 202 if queued or running |
| `GET /api/v1/jobs/{id}` | Public (job id is unguessable) | Status and progress for polling | 200 |
| `GET /api/v1/snapshots/{id}` | Public (private: member) | Snapshot status, stats, and graph URL | 200 |
| `GET /api/v1/snapshots/{id}/graph` | Public (private: member) | 302 to the CDN URL (public) or a 60 s signed URL (private) | 302 |
| `GET /api/v1/repos/{owner}/{repo}/files?ref=&path=` | Public | One file's neighbors (for the extension) | 200 |
| `GET /api/v1/repos/{owner}/{repo}/compare?base=&head=` | Public (private: member) | Diff summary; may return 202 with jobs while snapshots build | 200 / 202 |
| `GET /api/v1/explore?framework=&cursor=` | Public | Featured repositories with stats and thumbnails | 200 |
| `GET /api/v1/me` | User | Profile, installations count, preferences | 200 |
| `DELETE /api/v1/me` | User | Request account deletion (`user_purge` in 30 days, signs out) | 202 |
| `GET /api/v1/me/installations` | User | Installations and repositories with their settings | 200 |
| `PUT /api/v1/repos/{owner}/{repo}/settings` `{ prComments?, checkRuns?, includeDrafts? }` | User with admin or maintain on the repo | Update repo settings | 200 |
| `PUT` / `DELETE /api/v1/repos/{owner}/{repo}/follow` | User | Follow and unfollow (S15) | 204 |
| `GET` / `PUT /api/v1/me/notifications` | User | Digest preferences (S15) | 200 |
| `POST /api/v1/repos/{owner}/{repo}/tours`, `GET` / `PATCH` / `DELETE …/tours/{slug}` | User (GET is public for public and unlisted tours) | Tours (S15) | 201 / 200 / 204 |
| `GET /api/v1/unsubscribe?token=` | Token | One-click unsubscribe (S15) | 200 |
| `POST /api/github/webhook` | GitHub signature | Webhooks (§11.2) | 202 |
| `GET /api/github/install/start` | User | Start the installation flow | 302 |
| `GET /api/github/install/callback` | User + state | Finish the installation flow | 302 |
| `POST /api/internal/revalidate` `{ repositoryId }` | `Authorization: Bearer INTERNAL_API_SECRET` | Called by the worker when a snapshot is ready | 204 |
| `GET /api/health` | Public | DB reachability, last worker heartbeat age, queue depth (no secrets) | 200 / 503 |

### 9.3 Main shapes

```ts
// GET /api/v1/repos/{owner}/{repo}
interface RepoStatus {
  repository: { owner: string; name: string; fullName: string; isPrivate: boolean; defaultBranch: string | null;
                description: string | null; stars: number | null; archived: boolean };
  ref: string;                     // the requested ref or the default branch
  commitSha: string;
  snapshot: SnapshotView | null;   // for commitSha
  latestReady: SnapshotView | null;// any commit, newest; used for stale-while-revalidate
  job: JobView | null;             // active job for `snapshot`, if any
}
interface SnapshotView {
  id: string; status: "queued" | "running" | "ready" | "failed"; commitSha: string; engineCompat: number;
  stats: GraphSummary & { hotspots: Array<{ path: string; fanIn: number }>; entryPoints: string[] } | null;
  graphUrl: string | null;         // CDN URL (public) or /api/v1/snapshots/{id}/graph (private)
  error: { code: string; message: string } | null;
  finishedAt: string | null;
}
interface JobView {
  id: string; kind: string; status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  queuePosition: number | null;    // approximate, for queued jobs
  progress: { step: "downloading" | "extracting" | "parsing" | "resolving" | "building" | "uploading";
              done?: number; total?: number; startedAt: string } | null;
  error: { code: string; message: string } | null;
  snapshotId: string | null;
}
// GET /api/v1/repos/{owner}/{repo}/files?path=src/lib/auth.ts
interface FileNeighbors {
  commitSha: string;
  file: { path: string; kind: FileKind; loc: number; entryPoint: boolean; inCycle: boolean };
  imports: Array<{ path: string; typeOnly: boolean }>;      // ≤ 100, sorted
  importedBy: Array<{ path: string; typeOnly: boolean }>;   // ≤ 100, sorted
  packages: string[];
  counts: { imports: number; importedBy: number };
  mapUrl: string;                                           // https://repomind.dev/o/r/blob/{sha}/{path}
}
```

### 9.4 Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `INVALID_INPUT` | 400 | Validation failed (details in `message`) |
| `INVALID_REPO_URL` | 400 | Not a GitHub repository URL or `owner/repo` |
| `UNAUTHORIZED` | 401 | Sign-in required |
| `FORBIDDEN` | 403 | Signed in, but no access |
| `REPO_NOT_FOUND` | 404 | Not on GitHub, or not visible to us |
| `REF_NOT_FOUND` | 404 | Branch, tag, or commit doesn't exist |
| `NOT_FOUND` | 404 | Other missing resource |
| `REPO_PRIVATE` | 403 | Private; install the app (or no access) |
| `REPO_BLOCKED` | 451 | On the deny list |
| `REPO_EMPTY` | 422 | No files |
| `REPO_TOO_LARGE` | 422 | Over the hosted limits |
| `LANGUAGE_UNSUPPORTED` | 422 | No supported language found |
| `CONFLICT` | 409 | State conflict (for example, a tour slug that is taken) |
| `RATE_LIMITED` | 429 | Too many requests |
| `ANALYSIS_FAILED` | 500 | The engine failed on this repo |
| `ANALYSIS_TIMEOUT` | 504 | Over the time limit |
| `UPSTREAM_UNAVAILABLE` | 503 | GitHub or storage unavailable |
| `WEBHOOK_SIGNATURE_INVALID` | 401 | Bad webhook signature |
| `INTERNAL` | 500 | Anything unexpected (logged with a request id that is shown to the user) |

The registry lives in `apps/web/src/lib/errors.ts` and `packages/db/src/errorCodes.ts` (shared with the worker). Routes never hard-code status or message pairs.

### 9.5 Rate limits

| Bucket | Limit | Key |
|---|---|---|
| New analyses (cache misses), anonymous | 10 per hour | IP |
| New analyses, signed in | 60 per hour | user |
| Concurrent active new analyses | 2 anonymous / 5 signed in | IP / user |
| API reads (`GET /api/v1/*`) | 600 per minute | IP |
| Job polling | 120 per minute | IP |
| Webhooks | Not limited (signature-checked) | — |
| Embeds and badges | Not limited (cached) | — |

Bots (detected by user agent) can read cached pages but never start analyses.

### 9.6 Hosted analysis limits

| Limit | Public on demand | Featured | Private (app) |
|---|---|---|---|
| Tarball size | 200 MB | 500 MB | 200 MB |
| Files seen | 50,000 | 150,000 | 50,000 |
| Source files parsed | 20,000 | 60,000 | 20,000 |
| Largest file parsed | 1 MB | 1 MB | 1 MB |
| Time | 180 s | 600 s | 180 s |
| Memory (child) | 2 GB | 3 GB | 2 GB |
| PR reviews per installation per day | — | — | 200 (fair use during launch) |

---

## 10. Web routes and URL rules

### 10.1 Pages

| Route | Page | Auth |
|---|---|---|
| `/` | Landing | Public |
| `/explore` | Featured repos | Public |
| `/login` | Sign in | Public (redirects if signed in) |
| `/dashboard` | Connected repos, follows, tours | User |
| `/settings` | Profile, notifications, delete account | User |
| `/pricing` | Later (S17) | Public |
| `/about` | About | Public |
| `/-/docs/[...slug]` | Docs (MDX) | Public |
| `/-/privacy`, `/-/terms`, `/-/status` | Legal and status | Public |
| `/{owner}/{repo}` | Map at the default branch | Public (private: member) |
| `/{owner}/{repo}/tree/[...refAndPath]` | Map at ref, folder expanded | Same |
| `/{owner}/{repo}/blob/[...refAndPath]` | Map at ref, file focused | Same |
| `/{owner}/{repo}/commit/{sha}` | Map at commit | Same |
| `/{owner}/{repo}/compare/{base}...{head}` | Compare (S12) | Same |
| `/{owner}/{repo}/pull/{number}` | PR diff (S10) | Same |
| `/{owner}/{repo}/embed` | Embed builder (S09) | Public |
| `/{owner}/{repo}/embed.svg`, `/{owner}/{repo}/badge.svg` | Route handlers (S09) | Public (public repos only) |
| `/{owner}/{repo}/tours/{slug}` | Tour (S15) | Public/unlisted |
| `/{owner}/{repo}/opengraph-image` | OG image (file convention) | Public |

### 10.2 Reserved names

`/{owner}/{repo}` is a dynamic route, so any static two-segment route would hide a real GitHub repository. Rules:
1. **App-only routes with two or more segments live under `/-/`** (GitHub owners can't be named `-`).
2. **Single-segment pages** (`/explore`, `/login`, `/dashboard`, `/settings`, `/pricing`, `/about`, `/api`) are safe as long as we never build owner pages at `/{owner}`. Owner pages, if ever built, go under `/-/owners/{owner}`.
3. A request for `/{owner}` (one segment, not one of ours) redirects to `https://github.com/{owner}`.
4. **Spike RM-0007** confirms GitHub's reserved-name list. If `api` is not reserved by GitHub, the API moves to `/-/api`.

### 10.3 Ref resolution (git smart HTTP, protocol v2)

```
POST https://github.com/{owner}/{repo}.git/git-upload-pack
Headers: Content-Type: application/x-git-upload-pack-request, Git-Protocol: version=2
         (private: Authorization: Basic base64("x-access-token:" + installationToken))
Body (pkt-lines): command=ls-refs, then: symrefs, peel, ref-prefix HEAD,
                  ref-prefix refs/heads/{prefix}, ref-prefix refs/tags/{prefix}, flush
```

- `HEAD` alone gives the default branch's SHA plus `symref-target:refs/heads/main`.
- For `/tree/{a}/{b}/{c}/…` (refs can contain `/`), send `ref-prefix refs/heads/{a}` and `refs/tags/{a}`. Then choose the **longest** returned ref equal to `a`, `a/b`, `a/b/c`, …; the rest is the path. Peeled tags use the commit SHA.
- A 40-hex first segment is used as a SHA directly. A 7–39 hex segment is expanded with `GET /repos/{o}/{r}/commits/{short}` (1 REST call, cached forever).
- Results go to `repository_refs` and an in-memory LRU (TTLs in 04 §5). The same implementation (`@repomind/github`, `lsRefs()`) runs in web and worker, so no `git` binary is needed.
- A 404 or 401 from GitHub on a public request means not found or private: return `REPO_NOT_FOUND`, and let metadata decide whether to show the "private" message.

### 10.4 Viewer URL state

| Param | Example | Meaning |
|---|---|---|
| `focus` | `focus=src/lib/auth.ts` | Focused file (set automatically for `/blob/` URLs) |
| `depth` | `depth=2` | Focus depth (1–3, default 1) |
| `expand` | `expand=src,src/lib` | Expanded folders (comma-separated, URL-encoded) |
| `sel` | `sel=src/lib/db.ts` | Selected node (details panel) |
| `path` | `path=src/app/page.tsx..src/lib/db.ts` | Path-finder endpoints |
| `hide` | `hide=tests,stories,config,types,packages` | Filters (default `tests,stories,config`) |
| `view` | `view=outline` | `map` (default), `outline`, `cycles`, `hotspots` |
| `dir` | `dir=down` | Layout direction (`right` default) |

Unknown params are ignored. Params whose paths don't exist in the current graph are dropped with a toast ("That file isn't in this commit").

### 10.5 Canonical URLs

GitHub names are case-insensitive. If the casing in the URL differs from GitHub's casing (from metadata), the page issues a 308 redirect to the canonical casing. `<link rel="canonical">` points at `/{owner}/{repo}` without query params. Commit-pinned URLs are canonical to themselves.

---

## 11. GitHub App

### 11.1 Configuration (production "RepoMind", development "RepoMind Dev")

| Setting | Value |
|---|---|
| Homepage | `https://repomind.dev` |
| Callback URL (user authorization) | `https://repomind.dev/api/auth/callback/github` |
| Expire user tokens | Yes (8 h access, refresh tokens) |
| Setup URL | `https://repomind.dev/api/github/install/callback` (redirect on update: on) |
| Webhook URL and secret | `https://repomind.dev/api/github/webhook`, `GITHUB_WEBHOOK_SECRET` |
| Repository permissions | Contents: **Read** · Metadata: **Read** · Pull requests: **Read and write** (the summary comment) · Checks: **Read and write** |
| Account permissions | Email addresses: **Read** (digest only) |
| Subscribed events | Pull request, Push, Repository (installation events are always sent) |
| Installable by | Any account |

### 11.2 Webhook handlers

| Event | Action(s) | Handler |
|---|---|---|
| `installation` | `created` | Upsert the installation and repos from the payload; link to the sender if they are a known user; enqueue default-branch snapshots (priority 60) |
| | `deleted` | Set `deleted_at`; enqueue `installation_purge` |
| | `suspend` / `unsuspend` | Set or clear `suspended_at` (no jobs while suspended) |
| | `new_permissions_accepted` | Update `permissions` |
| `installation_repositories` | `added` / `removed` | Upsert or set `removed_at`; snapshots for added repos; purge private data for removed ones |
| `push` | — | Only if `ref == refs/heads/{default_branch}`: set `head_sha`, enqueue a snapshot (60) |
| `pull_request` | `opened`, `synchronize`, `reopened`, `ready_for_review` | Enqueue `pr_review` (80) unless it is a draft and drafts are excluded |
| `repository` | `renamed`, `transferred` | Update `owner` and `name` (the GitHub id is stable) |
| | `privatized` | Set `is_private`; delete public artifacts; re-snapshot into the private bucket |
| | `publicized` | The reverse |
| | `deleted` | Mark; purge after 7 days |
| Anything else | — | Record `ignored` |

### 11.3 PR comment template

````markdown
<!-- repomind:pr-summary:v1 -->
### RepoMind · Architecture changes

**2 areas touched** · ➕ **3 new internal dependencies** · 📦 **1 new package** · 🔁 **1 new cycle**
Changed files are used by **42 other files** and **3 entry points**.

```mermaid
flowchart LR
  n0["src/components"] --> n1["src/lib"]
  n1 --> n2["src/db"]
  classDef added stroke:#2F8F5B,stroke-width:2px
  class n2 added
```

| | Change |
|---|---|
| 🔁 New cycle | `src/lib/auth.ts` → `src/lib/session.ts` → `src/lib/auth.ts` |
| ➕ New dependency | `src/components/Cart.tsx` → `src/db/client.ts` |
| 📦 New package | `zod` (used by `src/lib/validate.ts`) |

[Open the interactive diff →](https://repomind.dev/acme/shop/pull/128)

<sub>Updated for `a1b2c3d` · [Settings](https://repomind.dev/dashboard) · [What is this?](https://repomind.dev/-/docs/pr-maps)</sub>
````

Rules:
- Every path is wrapped in backticks, and backticks inside paths are escaped.
- At most 10 rows per table, then "…and N more".
- The whole body stays under 60,000 characters (GitHub's limit is 65,536).
- Order: new rule violations, new cycles, new dependencies, new packages, removed items, fan-in jumps.
- The "no changes" variant is a single line: "No structural changes in this PR."

### 11.4 Check run

| Field | Value |
|---|---|
| Name | `RepoMind` |
| `head_sha` | The PR head |
| Output title | "2 areas touched · 1 new cycle" or "No structural changes" |
| Summary | The same as the comment, without the Mermaid block |
| Details URL | The diff page |
| Conclusion | `failure` only for new `error`-severity rule violations; `neutral` for too large or unsupported; otherwise `success` |

---

## 12. Rules file (`.repomind.yml`)

Parsed with `yaml` (which keeps source positions for error messages) and validated with zod. The JSON Schema is published at `https://repomind.dev/schema/repomind.v1.json` for editor autocomplete.

```yaml
version: 1

analysis:                         # optional hints for the engine
  exclude: ["**/fixtures/**", "scripts/**"]
  aliases:                        # bundler aliases that are not in tsconfig
    "@": "src"
    "~icons": "src/assets/icons"
  entryPoints: ["src/worker.ts"]

layers:                           # optional; listed top to bottom. A layer may import only layers below it
  - name: app
    paths: ["src/app/**"]
  - name: features
    paths: ["src/features/**"]
  - name: shared
    paths: ["src/lib/**", "src/components/**"]
layersSeverity: error             # error | warn | off (default error)

rules:
  - id: no-db-in-components
    description: UI components must not talk to the database directly.
    forbid: { from: "src/components/**", to: "src/db/**" }
    severity: error
  - id: server-only-from-api
    allowOnly: { to: "src/server/**", from: ["src/app/api/**", "src/server/**"] }
  - id: isolated-features
    isolate: "src/features/*"      # files in different subfolders of this folder must not import each other
  - id: no-cycles
    noCycles: { scope: "src/**" }
    severity: warn
  - id: small-fan-in
    maxDependents: { scope: "src/lib/**", max: 50 }
    severity: warn
  - id: core-packages
    forbidPackages: { from: "packages/core/**", allow: ["oxc-parser", "oxc-resolver", "ignore", "picomatch", "yaml", "zod"] }

options:
  includeTypeOnly: false          # type-only imports are ignored by rules unless true
```

| Rule type | Violation when |
|---|---|
| `forbid {from, to}` | An edge goes from a `from` file to a `to` file |
| `allowOnly {to, from[]}` | An edge goes into `to` from a file not matching any `from` |
| `isolate: "dir/*"` | An edge connects two different direct subfolders of `dir` |
| `noCycles {scope}` | A cycle has all its members inside the scope |
| `maxDependents {scope, max}` | A file in the scope has fan-in greater than `max` |
| `maxDependencies {scope, max}` | A file in the scope has fan-out greater than `max` |
| `forbidPackages {from, allow?, deny?}` | A file in `from` imports a package outside `allow`, or one in `deny` |
| `layers` | An edge goes from a lower layer to a higher one; files in no layer are ignored |

- Globs use `picomatch` with `dot: true`.
- `severity` defaults to `error`.
- Each violation has a stable key `ruleId|fromPath|toPath` (or `ruleId|cycle:{sorted members}`, or `ruleId|file:{path}`).
- Output: `{ ruleId, severity, message, from?, to?, cycle?, file?, key }`.

---

## 13. CLI (`repomind`)

```
repomind [dir]                       Analyze and open the local map (alias: repomind open)
  --port <n>                         Default 4400; falls back to a free port
  --no-open                          Don't open a browser
  --watch                            Re-analyze on changes and live-reload the page

repomind check [dir]                 Evaluate .repomind.yml
  --base <git-ref>                   Report only violations not present at <ref>
  --format text|json|github          Default text; "github" when GITHUB_ACTIONS=true
  --max-warnings <n>                 Exit 1 if warnings exceed n

repomind export [dir]                Write the graph or a diagram
  --format json|mermaid|svg|png|dot  Default json
  --out <file>                       Default stdout (png requires --out)
  --depth <n> --focus <path> --hide <list> --theme light|dark|auto

repomind diff <base> [head]          Compare git refs (head defaults to the working tree)
  --format text|markdown|json

repomind init                        Create a starter .repomind.yml (detects src/, app/, packages/)
Global: --config <path>  --quiet  --verbose  --no-color  --version  --help
```

| Exit code | Meaning |
|---|---|
| 0 | Success (`check`: no error-level violations and warnings within `--max-warnings`) |
| 1 | `check` found violations over the threshold |
| 2 | Usage or config error |
| 3 | Analysis failed |

- **`--format github`** prints `::error file={path},line={line},title=RepoMind {ruleId}::{message}` using `importSites` for line numbers.
- **The local server** binds to `127.0.0.1` only. It serves the static viewer bundle and `GET /graph.json`, and pushes `reload` events over Server-Sent Events in watch mode.
- **Bases:** `--base` and `diff` export the ref with `git archive {ref} | tar -x -C {tmp}`. They never check out or stash.
- **No telemetry and no network calls.** The viewer bundle ships inside the package.

---

## 14. MCP server (`@repomind/mcp`)

- **Transport:** stdio. Server name `repomind`, version from `package.json`.
- **Root:** `--root` or the current working directory. Analysis runs at startup (local mode) and stays up to date with a file watcher (04 §3.11).
- **SDK:** the official MCP TypeScript SDK. **Check the current package name and tool-registration API at implementation time;** it has changed between major versions.

| Tool | Input | Returns |
|---|---|---|
| `repomind_overview` | `{}` | Counts; top-level areas with file counts and the dependencies between areas; entry points (≤ 20); hotspots (≤ 10); cycles count (first 5) |
| `repomind_file` | `{ path }` | Kind, LOC, imports (files and packages), imported-by, cycle membership, entry-point reasons |
| `repomind_dependents` | `{ path, depth?: 1–5 }` | Files that depend on `path`, grouped by depth |
| `repomind_dependencies` | `{ path, depth?: 1–5 }` | Files and packages `path` depends on, by depth |
| `repomind_impact` | `{ paths: string[] }` | Every direct and indirect dependent of the given files, counts per area, affected entry points. Description: *"Call this before editing or deleting files to see what could break."* |
| `repomind_path` | `{ from, to }` | The shortest import chain, or "no path" |
| `repomind_cycles` | `{ path? }` | All cycles, or the cycles containing `path` |
| `repomind_check` | `{}` | Rule violations in the working tree (if `.repomind.yml` exists) |

- **Paths:** inputs accept relative or absolute paths inside the root; outputs are always relative.
- **Output:** compact text lines (one path per line, grouped with headings), at most 200 lines with "…and N more", plus `structuredContent` JSON for clients that support it.
- **Errors:** an unknown path returns a helpful message with the closest matches (by edit distance) rather than failing.

**Setup snippets** (in the docs; verify each client's current format before publishing):

```bash
# Claude Code (add --scope project to share it through .mcp.json)
claude mcp add repomind -- npx -y @repomind/mcp
```

```json
// Cursor: .cursor/mcp.json
{ "mcpServers": { "repomind": { "command": "npx", "args": ["-y", "@repomind/mcp"] } } }
```

```json
// VS Code: .vscode/mcp.json
{ "servers": { "repomind": { "type": "stdio", "command": "npx", "args": ["-y", "@repomind/mcp"] } } }
```

---

## 15. Browser extension (`apps/extension`)

```json
{
  "manifest_version": 3,
  "name": "RepoMind: code maps on GitHub",
  "permissions": ["storage"],
  "host_permissions": ["https://github.com/*", "https://repomind.dev/*"],
  "background": { "service_worker": "background.js", "type": "module" },
  "content_scripts": [{ "matches": ["https://github.com/*"], "js": ["content.js"], "css": ["content.css"], "run_at": "document_idle" }],
  "options_page": "options.html"
}
```

| Page type (from the URL) | Integration |
|---|---|
| Repo home or `/tree/…` | A **Map** button next to the repository's Code button (fallback: a small floating button). It opens `repomind.dev/{o}/{r}/tree/{ref}/{path}`. |
| `/blob/{ref}/{path}` | A collapsible panel above the file: "Imported by 23 · Imports 6". It loads on click by default (setting: auto-load). Lists link to GitHub file pages and to the map. |
| `/pull/{n}` and `/pull/{n}/files` | A summary card: areas touched, new dependencies, cycles, from `/api/v1/repos/{o}/{r}/compare`. |

- **Navigation:** GitHub is a single-page app, so re-run detection on `turbo:load`, `popstate`, and URL changes observed with a `MutationObserver`. Remove old injected nodes first.
- **Privacy:** if the page shows GitHub's "Private" repository label, do nothing and send nothing. There is no analytics in the extension.
- **Firefox:** MV3 host permissions are optional there, so the options page asks for them.
- **Settings** (`chrome.storage.sync`): which integrations are on, auto-load file panels, theme (follow GitHub, light, dark).

---

## 16. VS Code extension (`apps/vscode`)

| Contribution | Detail |
|---|---|
| Activation | `workspaceContains:**/{package.json,tsconfig.json,jsconfig.json}`, or on command |
| View `repomind.dependencies` (Explorer) | Tree for the active editor: **Imports** (files, packages), **Imported by**, **Cycles** |
| Commands | `RepoMind: Open Map`, `RepoMind: Reveal Current File in Map`, `RepoMind: Show Impact of Current File`, `RepoMind: Refresh` |
| Status bar | `◇ 3 cycles` (click → the cycles view); hidden when there are 0 |
| Diagnostics | Rule violations on the import line (from `importSites`), source `RepoMind` |
| Settings | `repomind.enable`, `repomind.exclude` (globs), `repomind.rules.enabled`, `repomind.map.direction` |

- **Engine:** runs in a `worker_threads` worker inside the extension host via `createLiveGraph`. It updates on save, create, delete, and rename (`workspace.createFileSystemWatcher`).
- **Map webview:** loads the viewer bundle with a strict CSP (`default-src 'none'; script-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'`). Messages: `openFile(path)` and `reveal(path)`.

---

## 17. Email (weekly digest)

| Item | Value |
|---|---|
| When | Monday 08:00 UTC: the scheduler enqueues one `digest` job per user with `weekly_digest = true` and at least one follow |
| Period key | ISO week, e.g. `2027-W07` |
| Content per repo | Only if the default branch moved and something notable changed: new cycles, new top-level folders, packages added or removed, fan-in jumps, a file count change above 10% |
| Links | Compare view `/{o}/{r}/compare/{oldSha}...{newSha}`, the map, and unfollow |
| Format | HTML (simple, inline styles, follows the tokens) and plain text |
| Sender | `RepoMind <digest@repomind.dev>` via Resend; SPF, DKIM, and DMARC set up in DNS |
| Headers | `List-Unsubscribe: <https://repomind.dev/api/v1/unsubscribe?token=…>`, `List-Unsubscribe-Post: List-Unsubscribe=One-Click` |
| Skip | No notable changes in any followed repo means no email |
| Idempotency | Insert into `email_log (user_id, 'digest', period_key)` before sending; a conflict means it was already sent |

---

## 18. Analytics events (PostHog)

Rules:
- Anonymous visitors are tracked cookielessly (no persistent id across days). Signed-in users are identified by our user id, never by email.
- **Never send private repo names, file paths of private repos, or tokens.** For private repos send `repo_private: true` and a hashed repository id.
- No analytics in the CLI, MCP server, or extensions.

| Event | Where | Properties |
|---|---|---|
| `map_viewed` | Client | `repo`, `ref_type` (default, branch, tag, sha), `cache` (hit, stale, miss), `ms_to_map`, `files`, `visible_nodes`, `source` (direct, embed, pr_comment, share, explore, extension, search, other) |
| `analysis_requested` | Server | `repo`, `reason`, `signed_in` |
| `analysis_finished` | Server | `repo`, `status`, `error_code`, `ms_total`, `files`, `queue_ms` |
| `map_action` | Client | `action` (expand, collapse, focus, search, path, cycles, hotspots, filter, peek, outline, export), `repo` |
| `share_link_copied` | Client | `repo`, `permalink` |
| `export_downloaded` | Client | `repo`, `format` |
| `embed_snippet_copied` | Client | `repo`, `format` (markdown, html) |
| `install_cta_clicked` | Client | `location` (map_banner, pr_page, dashboard, landing) |
| `app_installed` | Server | `installation_id`, `repo_count`, `account_type` |
| `pr_review_posted` | Server | `mode`, `has_changes`, `ms_total`, `repo_private` |
| `signed_up` / `signed_in` / `account_deleted` | Server | — |
| `language_requested` | Client | `repo`, `language` |
| `wrong_edge_reported` | Client | `repo` |
| `follow_added` / `tour_created` / `digest_sent` | Server | `repo` |

The source of a visit comes from `?ref=` parameters that we add to our own links (embed footer `ref=embed`, PR comment `ref=pr`, share links `ref=share`) and from the `Referer` header.

---

## 19. Configuration and environment variables

Each app validates its own variables with zod in `src/env.ts` at startup and fails fast. Every variable is listed in that app's `.env.example` with a comment.

| Variable | web | worker | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` / `SITE_URL` | ✓ | ✓ | Canonical origin |
| `NEXTAUTH_URL`, `NEXTAUTH_SECRET` | ✓ | | Auth |
| `SERVER_ENCRYPTION_KEY` | ✓ | ✓ | 32+ bytes; encrypts user tokens |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | ✓ | | The GitHub App's OAuth credentials |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY` | ✓ | ✓ | PEM; `\n`-escaped is accepted |
| `GITHUB_WEBHOOK_SECRET` | ✓ | | |
| `GITHUB_PUBLIC_INSTALLATION_ID` | ✓ | ✓ | Our own installation, used for public metadata reads |
| `DATABASE_URL` | ✓ | | Pooled, transaction mode (`prepare: false`) |
| `DATABASE_DIRECT_URL` | | ✓ | Session connection (LISTEN, migrations) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | ✓ | ✓ | The web key is read-only |
| `R2_PUBLIC_BUCKET`, `R2_PRIVATE_BUCKET`, `ARTIFACT_PUBLIC_BASE_URL` | ✓ | ✓ | `https://cdn.repomind.dev` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | ✓ | | Optional in dev (in-memory fallback) |
| `INTERNAL_API_SECRET` | ✓ | ✓ | Worker → web revalidation |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | ✓ | ✓ | The worker sends server events |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN` | ✓ | ✓ | The auth token is for source maps (build only) |
| `RESEND_API_KEY` | | ✓ | Digest (S15) |
| `WORKER_ID`, `WORKER_CONCURRENCY`, `WORK_DIR` | | ✓ | Defaults: hostname, 2, `/tmp/repomind` |
| `LIMITS_*` | | ✓ | Optional overrides of 05 §9.6 |
| `ANALYSIS_ENABLED` | ✓ | ✓ | Kill switch: `false` stops new analyses (cached maps still work) |
| `PR_COMMENTS_ENABLED` | | ✓ | Kill switch: `false` stops all writes to GitHub (comments and checks) |
| `SCHEDULER_ENABLED` | | ✓ | `false` pauses scheduled jobs (featured refresh, cleanup, digest) |
| `RATE_LIMIT_ANON_ANALYSES_PER_HOUR` | ✓ | | Override for the anonymous new-analysis limit (default 10) |

**Removed** from the old `.env.example`:
- `GEMINI_API_KEY`;
- `RAZORPAY_*`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`;
- `REDIS_*` and `ANALYSIS_EXECUTION_MODE` (BullMQ);
- `WORKSPACE_DATABASE_MODE`;
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (we connect with `DATABASE_URL`);
- `EXTENSION_TOKEN_SECRET`, `EXTENSION_ALLOWED_ORIGINS`;
- `DIRECT_URL` (renamed to `DATABASE_DIRECT_URL`).

---

## 20. HTTP caching headers

| Response | `Cache-Control` | Other |
|---|---|---|
| Graph artifact (public, CDN) | `public, max-age=31536000, immutable` | `Content-Encoding: gzip` |
| Map page for a pinned commit | Handled by Next.js caching; the CDN may cache for 1 day | — |
| Map page for a branch | Short-lived; revalidated by tag when a snapshot is ready | — |
| `embed.svg`, `badge.svg` | `public, max-age=300, s-maxage=300, stale-while-revalidate=86400` | `ETag`; `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`; `X-Content-Type-Options: nosniff` |
| Placeholder embed (first analysis) | `public, max-age=60` | — |
| `GET /api/v1/repos/...` | `private, no-cache` | — |
| `GET /api/v1/repos/.../files` | `public, s-maxage=3600` if the ref is a full SHA, else `s-maxage=300` | — |
| `GET /api/v1/jobs/{id}` | `no-store` | — |
| Auth, dashboard, settings, webhooks | `private, no-store` | Already set in `next.config.ts` |

---

## 21. Observability fields

- **Log line (JSON):** `ts`, `level`, `msg`, `service` (web, worker), `version` (git SHA), `request_id`, `job_id`, `job_kind`, `repo` (public full name or repo uuid), `duration_ms`, `error_code`.
- **Never log:** tokens, cookies, `Authorization` headers, email addresses, private file paths.
- **Sentry tags:** `service`, `job_kind`, `error_code`, `engine_compat`, `repo_private`.
- **Health:** `GET /api/health` returns `{ db: "ok", workerHeartbeatAgeSeconds, queue: { queued, running, oldestQueuedSeconds } }`.
- **SQL views** for dashboards: `v_queue_depth` (by kind and priority), `v_job_durations_24h` (p50, p90 by kind), `v_snapshot_outcomes_24h` (ready or failed by error code), `v_webhook_lag` (received → processed).

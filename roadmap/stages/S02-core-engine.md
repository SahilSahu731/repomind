# S02 · Core engine (JavaScript and TypeScript)

> **Goal:** `@repomind/core` turns any JS/TS folder into an accurate, deterministic `RepoGraph`, fast enough for 20,000-file repos.
> **Estimate:** 3 weeks · **Depends on:** S01 · **Milestone:** part of M1 · **Status:** not started

## Why this stage matters

"Computed, not guessed" is the whole product. If the engine misses tsconfig aliases, workspace packages, or re-exports, the map is wrong, and nothing else matters. This stage also creates the accuracy benchmark that keeps it right forever.

## Exit criteria

- [ ] The accuracy benchmark (RM-0211) on 20 pinned repos shows **≥ 99%** agreement with the TypeScript compiler oracle, with every remaining difference documented
- [ ] Performance budgets in 06 §10 (engine rows) are met on the perf benchmark (RM-0212)
- [ ] Output is deterministic: two runs on every benchmark repo give byte-identical JSON (with `analyzedAt` fixed)
- [ ] `packages/core` line coverage ≥ 90%
- [ ] `pnpm analyze <path>` and `pnpm analyze --github owner/repo` print a summary and write `graph.json`

## Out of scope

- Layout and rendering (S03), the hosted pipeline (S05)
- Rules evaluation (S12), live incremental updates (S13), Python (S16)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0201 | Graph format v1: types, schema, validation | feature | M | RM-0105 | todo |
| RM-0202 | File discovery | feature | M | RM-0201 | todo |
| RM-0203 | File classification | feature | S | RM-0202 | todo |
| RM-0204 | Project context: packages, workspaces, tsconfigs, frameworks, config hints | feature | L | RM-0202 | todo |
| RM-0205 | JS/TS import extraction | feature | L | RM-0201 | todo |
| RM-0206 | Resolver | feature | L | RM-0204, RM-0205 | todo |
| RM-0207 | Graph builder | feature | M | RM-0203, RM-0206 | todo |
| RM-0208 | Cycles, entry points, orphans, barrels | feature | M | RM-0207 | todo |
| RM-0209 | `analyze()`: orchestration, worker pool, limits, progress | feature | M | RM-0208 | todo |
| RM-0210 | Graph queries: index, neighbors, path, impact | feature | M | RM-0201 | todo |
| RM-0211 | Accuracy benchmark and golden summaries | feature | L | RM-0209 | todo |
| RM-0212 | Performance benchmark and budgets | feature | M | RM-0209 | todo |
| RM-0213 | Dev script `pnpm analyze` | chore | S | RM-0209 | todo |

RM-0205 and RM-0210 can run in parallel with RM-0202–RM-0204.

---

### RM-0201 · Graph format v1: types, schema, validation
**Why:** every other part reads this format. It must be exact and documented first.
**Do:**
- [ ] Write the types in `packages/core/src/graph/types.ts` exactly as in 05 §2, plus `FileFlags`, `EdgeFlags`, and `ENGINE_COMPAT = 1`.
- [ ] Write the zod schema and generate `packages/core/schema/graph-v1.json` (JSON Schema) at build time.
- [ ] `validateGraph()` checks every invariant in 05 §2.
- [ ] A stable serializer with fixed key order.
- [ ] `packages/core/docs/graph-format.md`: a human-readable version of 05 §2 for outside users.
**Done when:**
- [ ] Tests cover each invariant failing on purpose
- [ ] Serializing the same object twice gives identical bytes
**Refs:** 05 §2 · ADR-004

### RM-0202 · File discovery
**Why:** decide which files exist and which to ignore, quickly and safely.
**Do:**
- [ ] A breadth-first walker using `fs.opendir` that never follows symlinks.
- [ ] Apply the always-ignored folders (05 §3.2), nested `.gitignore` files (with the `ignore` package), and `analysis.exclude`.
- [ ] Read `.gitattributes` for `linguist-generated` and `linguist-vendored`.
- [ ] Binary detection (extension list, NUL byte in the first 8 KB).
- [ ] Enforce `maxFiles` and set `truncated`. Record skipped-file diagnostics.
- [ ] Fixtures: nested gitignore, negation patterns, symlink loop, vendored folder, binary files.
**Done when:**
- [ ] All fixtures produce the expected file tables
- [ ] Discovery of a 50,000-file tree takes under 2 seconds
**Refs:** 05 §3.2 · 07 T3

### RM-0203 · File classification
**Why:** tests, configs, generated files, and types must be marked so the viewer can hide them and metrics stay honest.
**Do:**
- [ ] Implement the language-by-extension and kind rules in 05 §3.3 (first match wins), including `@generated` and `DO NOT EDIT` header detection.
**Done when:**
- [ ] A table-driven test covers every rule row, plus tricky paths (`src/test-utils.ts` is source, not test)
**Refs:** 05 §3.3

### RM-0204 · Project context: packages, workspaces, tsconfigs, frameworks, config hints
**Why:** accurate resolution depends on knowing the workspaces, tsconfig paths, and frameworks.
**Do:**
- [ ] Find every `package.json`. Expand workspaces from the npm/yarn `workspaces` field (array or object form) and `pnpm-workspace.yaml`.
- [ ] Find `tsconfig*.json` and `jsconfig.json`. Parse them as JSONC. Follow `extends` chains (relative paths and in-repo packages; record `TSCONFIG_EXTENDS_MISSING` otherwise). Build a nearest-config lookup per folder that respects `include`, `exclude`, and `files`.
- [ ] Detect frameworks per workspace from dependencies (05 §3.4).
- [ ] `loadConfig(root)`: read `.repomind.yml`, validate only the `analysis` section here (full rules come in S12), and record `CONFIG_INVALID` diagnostics with line numbers.
**Done when:**
- [ ] Fixtures pass: npm workspaces, pnpm workspaces, a nested tsconfig with an `extends` chain, `baseUrl` only, `paths` with several targets, missing `extends`, and an invalid `.repomind.yml`
**Refs:** 05 §3.4 · 05 §12

### RM-0205 · JS/TS import extraction
**Why:** capture every import form exactly, with its kind.
**Do:**
- [ ] Use `oxc-parser` with JSX enabled. Read the module record for ES imports and re-exports, and walk the AST for `require`, `require.resolve`, `import x = require()`, and triple-slash references. Implement every row of the table in 05 §3.5.
- [ ] Compute `loc` and `onlyReexports`. Recover partial imports on parse errors and set the flag.
- [ ] Skip files over `maxParseBytes` (`TOO_LARGE`). Cap imports per file.
- [ ] Write down the oxc version and field names used in `packages/core/docs/resolution.md`.
**Done when:**
- [ ] One unit test per syntax row, including type-only mixed with value imports, template-literal dynamic imports, and computed dynamic imports (diagnostic)
- [ ] Parsing 10,000 files on one core takes under 5 seconds
**Refs:** 05 §3.5 · ADR-003 · RM-0005 report

### RM-0206 · Resolver
**Why:** this decides whether each arrow is right.
**Do:**
- [ ] Implement 05 §3.6 step by step:
  - built-ins and URLs;
  - relative paths (with `extensionAlias`);
  - tsconfig `paths` (longest pattern first, several targets) and `baseUrl`;
  - `analysis.aliases`;
  - workspace packages, with the `exports` conditions order and the `dist/` → `src/` and `.js` → `.ts` fallbacks;
  - externals, with scope-aware package names.
- [ ] Configure `oxc-resolver` with no `node_modules` lookup, and reject any result outside the root.
- [ ] Cache resolutions by `(fromDir, specifier, tsconfig)`.
- [ ] Record unresolved diagnostics with the right codes.
**Done when:**
- [ ] There is a fixture for every branch of the algorithm, each with an expected result. Include: `.js` imports of `.ts` files, a directory with an `index`, a folder with a local `package.json` `main`, a workspace using `exports` subpaths, a workspace whose `main` points to a missing `dist/`, a scoped external, `node:` and bare built-ins, and a path escaping the root
- [ ] Resolution results never point outside the root
**Refs:** 05 §3.6 · ADR-003

### RM-0207 · Graph builder
**Why:** turn resolved imports into the sorted, deduplicated graph.
**Do:**
- [ ] Implement 05 §3.7: files and asset nodes, edge flag merging (including the `TYPE_ONLY` rule), package edges, sorting, the summary, and diagnostics caps and totals.
**Done when:**
- [ ] Golden-file tests on 10 fixtures match the expected `graph.json`
- [ ] `validateGraph` passes on all of them
**Refs:** 05 §2 · 05 §3.7

### RM-0208 · Cycles, entry points, orphans, barrels
**Why:** these are the facts users care about most ("where do I start?", "what's tangled?").
**Do:**
- [ ] Iterative Tarjan SCC (type-only edges excluded by default); self-loops count as cycles.
- [ ] Entry-point rules for every framework row in 05 §3.8, plus `package.json` `main`, `module`, `bin`, and `exports`, `analysis.entryPoints`, and the `no-dependents` fallback.
- [ ] Orphan and barrel flags.
**Done when:**
- [ ] Fixtures: a Next.js app (App and Pages router, route groups `(group)`, parallel routes `@slot`), a Vite app, a React Router app, a CLI with a `bin` object, a library with an `exports` map, a 3-file cycle, and a self-import
- [ ] A 100,000-edge synthetic graph runs SCC in under 200 ms without stack overflow
**Refs:** 05 §3.8

### RM-0209 · `analyze()`: orchestration, worker pool, limits, progress
**Why:** one call that does it all, used by every surface.
**Do:**
- [ ] `analyze(options)` as in 05 §3.1:
  - a parse worker pool (`worker_threads`, sized by `concurrency`);
  - resolution in the main thread;
  - progress callbacks per step;
  - `AbortSignal` support;
  - all limits from 05 §3.12;
  - timings per step;
  - `mode: "local"` adds `importSites`.
- [ ] Deterministic ordering, whatever order the workers finish in.
**Done when:**
- [ ] The same repo analyzed with concurrency 1 and 8 gives identical output
- [ ] Aborting mid-run stops all workers within 1 second
- [ ] Hitting a limit sets `truncated` and the right diagnostic total
**Refs:** 05 §3.1 · 05 §3.11–3.12

### RM-0210 · Graph queries: index, neighbors, path, impact
**Why:** the viewer, MCP server, CLI, and PR comments all ask the same questions.
**Do:**
- [ ] `createIndex` with CSR adjacency (`Uint32Array`), the path map, and fan-in/fan-out.
- [ ] `neighbors` (by depth), `shortestPath` (BFS), and `impact` (reverse BFS, with affected entry points), each with the `includeTypeOnly` option.
**Done when:**
- [ ] Unit tests on hand-made graphs, including disconnected parts, cycles, and type-only-only paths
- [ ] On a 20,000-node graph, each query takes under 50 ms
**Refs:** 05 §3.9

### RM-0211 · Accuracy benchmark and golden summaries
**Why:** proof that maps are right, and a guard that they stay right.
**Do:**
- [ ] `packages/core/bench/repos.json`: 20 public repos pinned to SHAs, covering:
  - Next.js apps (2);
  - Vite apps (2);
  - pnpm monorepos (3);
  - yarn and npm workspaces (2);
  - Node CLIs in CommonJS (2);
  - libraries with `exports` maps (3);
  - repos with heavy `paths` aliases (2);
  - mixed JS/TS (2);
  - a large repo of 10,000+ files (2).
- [ ] `pnpm bench:accuracy`:
  - downloads tarballs (cached in `~/.cache/repomind-bench`);
  - runs `analyze`;
  - runs the TypeScript compiler oracle (`ts.resolveModuleName` with each file's tsconfig, workspaces mapped through `paths`, node_modules stubbed);
  - reports agreement per repo plus a list of disagreements.
- [ ] Golden summaries (counts per repo) are committed. A CI test fails if they change without an `ENGINE_COMPAT` bump.
- [ ] A nightly workflow runs the full benchmark and posts the report as an artifact.
- [ ] `packages/core/docs/resolution.md` documents the known, accepted differences.
**Done when:**
- [ ] Overall agreement is ≥ 99%, and the report is linked in this stage's exit criteria
**Refs:** 05 §3.6 · 05 §3.11 · 06 §9

### RM-0212 · Performance benchmark and budgets
**Why:** big repos must work, and must stay fast as the engine grows.
**Do:**
- [ ] `pnpm bench:perf` on three sizes (about 1k, 5k, and 20k source files from the benchmark list), measuring time per step and peak RSS.
- [ ] Store the baselines. CI runs the small case on engine PRs and fails if it is more than 20% slower.
- [ ] Profile and fix the top hot spots until the budgets in 06 §10 pass on a 2-vCPU machine.
**Done when:**
- [ ] The budget table in 06 §10 (engine rows) is met, with numbers recorded in the PR
**Refs:** 06 §10

### RM-0213 · Dev script `pnpm analyze`
**Why:** a quick way for us (and S03 and S06 development) to produce real graphs.
**Do:**
- [ ] `pnpm analyze <path> [--out graph.json] [--github owner/repo[@ref]]`. The GitHub form downloads the codeload tarball to a temp dir (a simple version; the hardened one is RM-0504).
- [ ] Print the summary: counts, top hotspots, entry points, cycles, and diagnostic totals.
**Done when:**
- [ ] `pnpm analyze --github honojs/hono` prints a summary and writes a valid graph
**Refs:** 05 §3.1

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

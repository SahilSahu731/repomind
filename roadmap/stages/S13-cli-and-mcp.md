# S13 · CLI and MCP server

> **Goal:** `npx repomind` gives a local map in seconds, `repomind check` runs in CI, and `@repomind/mcp` gives AI coding agents the exact dependency graph. Everything runs locally.
> **Estimate:** 3 weeks · **Depends on:** S11 (and S12 for `check`) · **Milestone:** M4 · **Status:** not started

## Why this stage matters

These tools make RepoMind part of the daily loop for builders who code with AI (01 §6): private code, no upload, used many times a day. They are also a second launch moment (09 §5).

## Exit criteria

- [ ] `npx repomind` opens the local map in ≤ 5 s for a 2,000-file repo; watch mode updates in ≤ 1 s after a save
- [ ] `repomind check --base origin/main` in GitHub Actions shows inline annotations and exits with the right codes
- [ ] The MCP server works in Claude Code and Cursor (and one more client), with documented one-line setup; the tools answer in under 200 ms on a 5,000-file repo
- [ ] `repomind` and `@repomind/mcp` are published to npm with provenance; `@repomind/core`, `layout`, and `render` are published too
- [ ] Docs pages for the CLI and MCP are live

## Out of scope

- VS Code (S14), telemetry (never, ADR-014)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1301 | CLI package and the release pipeline | chore | M | RM-0106 | todo |
| RM-1302 | `repomind` / `open`: local server and map | feature | M | RM-1303, RM-1304 | todo |
| RM-1303 | Standalone viewer bundle | feature | M | RM-0606 | todo |
| RM-1304 | Live graph: incremental updates in the engine | feature | L | RM-0209 | todo |
| RM-1305 | `repomind check` | feature | M | RM-1202, RM-1301 | todo |
| RM-1306 | `repomind export` and `repomind diff` | feature | M | RM-1301 | todo |
| RM-1307 | `repomind init` | feature | S | RM-1201 | todo |
| RM-1308 | MCP server | feature | L | RM-1304 | todo |
| RM-1309 | MCP setup and client testing | chore | S | RM-1308 | todo |
| RM-1310 | Docs, GitHub Action, and launch #2 | docs | M | RM-1302–RM-1309 | todo |

---

### RM-1301 · CLI package and the release pipeline
**Why:** a solid base, published safely.
**Do:**
- [ ] `packages/cli` with the bin `repomind` (or the fallback name from RM-0002). A command parser (`cac` or `commander`), config discovery (`--config`, then `.repomind.yml` upward), logging levels, colors, and `--version`/`--help`.
- [ ] A release workflow:
  - Changesets publishes `repomind`, `@repomind/core`, `layout`, `render`, and `mcp`;
  - npm **trusted publishing** with provenance (no long-lived token);
  - a dry run on a pre-release tag first.
**Done when:**
- [ ] A `0.x` pre-release is installable with `npx repomind@next --version`, and the provenance shows on npm
**Refs:** 05 §13 · 06 §16 · 07 T17

### RM-1302 · `repomind` / `open`: local server and map
**Why:** the private, local version of the URL swap.
**Do:**
- [ ] Analyze the current directory (local mode), start a server on `127.0.0.1` (port 4400 or free), serve the viewer bundle and `/graph.json`, and open the browser (`--no-open`).
- [ ] `--watch`: use the live graph (RM-1304) and push `reload` events over SSE.
- [ ] Host adapter: "Open file" opens the local editor (`$EDITOR`, or a `vscode://file/...` link), and source peek reads the local file through the server (paths validated to stay inside the root).
**Done when:**
- [ ] The exit-criteria timings are met
- [ ] The server refuses non-local connections
- [ ] A path-traversal request (`/source?path=../../etc/passwd`) is rejected (07 T20)
**Refs:** 05 §13 · 04 §3.11 · 07 T20

### RM-1303 · Standalone viewer bundle
**Why:** the same viewer, without Next.js.
**Do:**
- [ ] A Vite build of `@repomind/viewer` plus `@repomind/ui` into a static app that takes the graph from `/graph.json` or `window.__REPOMIND_GRAPH__`. Shipped inside the CLI package, and reused by VS Code (S14).
**Done when:**
- [ ] The bundle is ≤ 600 KB gzipped, works offline, and passes the viewer smoke tests
**Refs:** 04 §3.5

### RM-1304 · Live graph: incremental updates in the engine
**Why:** agents and watch mode need an always-current graph without full re-analysis.
**Do:**
- [ ] `createLiveGraph(options)` (05 §3.1):
  - initial analysis;
  - `update({ changed, added, removed })` that re-extracts the changed files, re-resolves their imports, re-checks unresolved imports that could now match, and recomputes cycles and entry points cheaply;
  - a full rebuild when `package.json`, a tsconfig, or `.repomind.yml` changes.
- [ ] A watcher helper (chokidar or `fs.watch`, debounced 300 ms, respecting the ignore rules).
**Done when:**
- [ ] A property test: after random edit sequences, the live graph equals a fresh `analyze()` result
- [ ] A one-file update takes ≤ 200 ms on a 10,000-file repo
**Refs:** 04 §3.11 · 05 §3.1

### RM-1305 · `repomind check`
**Why:** rules in any CI, not only through our GitHub App.
**Do:**
- [ ] Evaluate the rules (RM-1202) with `--format text|json|github` (GitHub annotations with lines from `importSites`).
- [ ] `--base <ref>`: export the base with `git archive` into a temp dir, analyze it, and report only new violations.
- [ ] `--max-warnings`. Exit codes per 05 §13.
**Done when:**
- [ ] Tests for each format and exit code
- [ ] A demo workflow in a sandbox repo shows inline annotations on a PR
**Refs:** 05 §13 · 05 §12

### RM-1306 · `repomind export` and `repomind diff`
**Why:** diagrams for docs, and structure diffs anywhere.
**Do:**
- [ ] `export`: json, mermaid, svg, png, and dot, with `--depth`, `--focus`, `--hide`, `--theme`, and `--out`.
- [ ] `diff <base> [head]`: the working tree by default; the base via `git archive`; output as text, markdown (the same as the PR comment body), or json.
**Done when:**
- [ ] Snapshot tests of the outputs
- [ ] `diff` never changes the working copy (tested)
**Refs:** 05 §13 · 05 §3.10

### RM-1307 · `repomind init`
**Why:** a good starting config in one command.
**Do:**
- [ ] Detect common layouts (Next.js `app/`, `src/components`, `src/lib`, monorepo `packages/*`) and write a commented `.repomind.yml` with suggested layers and a no-cycles warning. Never overwrite an existing file (`--force` to replace it).
**Done when:**
- [ ] The generated file is valid for 5 fixture layouts
**Refs:** 05 §12

### RM-1308 · MCP server
**Why:** "your AI agent now knows what depends on what."
**Do:**
- [ ] `packages/mcp` using the official MCP TypeScript SDK (check the current package and API). Stdio transport.
- [ ] Startup analysis and the live graph with a watcher.
- [ ] The tools in 05 §14 with zod input schemas, careful descriptions that guide when to call each tool, compact text output (≤ 200 lines), and `structuredContent`.
- [ ] Helpful errors with the closest path matches. `--root` option.
**Done when:**
- [ ] Protocol-level tests with the SDK's in-memory client cover each tool and its errors
- [ ] Tool calls take ≤ 200 ms on a 5,000-file repo
**Refs:** 05 §14 · 04 §4.6

### RM-1309 · MCP setup and client testing
**Why:** setup must be one copy-paste.
**Do:**
- [ ] Verify and document the setup for Claude Code (`claude mcp add …`), Cursor (`.cursor/mcp.json`), VS Code (`.vscode/mcp.json`), and one more client, checking each client's current format.
- [ ] Record a short demo of an agent using `repomind_impact` before a refactor.
**Done when:**
- [ ] Each documented setup is tested on a clean machine or container; the demo is recorded
**Refs:** 05 §14

### RM-1310 · Docs, GitHub Action, and launch #2
**Why:** tools without docs and a launch don't get used.
**Do:**
- [ ] Docs pages: CLI reference, a CI recipe (including a composite GitHub Action `repomind/check-action` that wraps `npx repomind check`), and the MCP guide.
- [ ] Update the landing page's "CLI and MCP" section from "coming soon" to live.
- [ ] Launch #2 per 09 §5: MCP registry and directory listings, posts, and the demo video.
**Done when:**
- [ ] Docs are live; the action works in a sandbox repo; launch posts are done
**Refs:** 09 §5 · 05 §13–14

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

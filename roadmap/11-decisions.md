# 11 · Decisions

A log of important choices: what we decided, why, and what we gave up. Don't reopen a decision without new information; when you do, add a new entry that supersedes the old one.

**Format:** each entry has a status (Proposed, Accepted, Superseded by ADR-xxx), a date, the context, the decision, the consequences, and the alternatives we rejected.

---

## ADR-001 · Deterministic maps, no AI in the analysis path
**Status:** Accepted · 2026-11-28

**Context:** The previous product generated AI reports that cost API credits per analysis, could be wrong, and differed between runs. "Explain this repo" is already done by every AI chat tool.

**Decision:** RepoMind computes maps by parsing imports. No language model is used to produce or alter the graph.

**Consequences:**
- Exact and repeatable output, near-zero marginal cost, and a clear differentiator ("computed, not guessed").
- We give up natural-language explanations; an opt-in version is in the parking lot.

**Rejected:** AI summaries on top of the graph (cost, trust); AI-generated diagrams (accuracy).

## ADR-002 · pnpm workspaces + Turborepo, with `apps/` and `packages/`
**Status:** Accepted · 2026-11-28

**Context:** We need a web app, a worker, extensions, and publishable libraries that share code.

**Decision:**
- pnpm workspaces and Turborepo task caching.
- Deployables live in `apps/`, libraries in `packages/`.
- Internal packages are consumed as TypeScript source; published packages build to `dist/`.

**Consequences:**
- Strict dependency boundaries and fast cached CI.
- Contributors need pnpm (via corepack).

**Rejected:**
- npm workspaces (slower; phantom dependencies).
- Nx (more machinery than we need).
- Flat root folders (`web/`, `extension/`): unclear where libraries go, and harder to enforce boundaries.

## ADR-003 · oxc-parser + oxc-resolver for JavaScript and TypeScript
**Status:** Accepted, pending the RM-0005 spike · 2026-11-28

**Context:** The old graph builder used regular expressions and resolved only `./`, `../`, and `@/`, so it missed tsconfig paths, workspaces, re-exports, and more.

**Decision:**
- Parse with `oxc-parser` (Rust, very fast, gives import/export records).
- Resolve with `oxc-resolver` (Node and TypeScript resolution, including tsconfig `paths` and `extensionAlias`).
- Our own logic for workspaces, aliases, and externals.

**Consequences:**
- Fast enough to parse 20,000 files in seconds.
- These are native modules, so the worker, CLI, and VS Code builds must ship the right platform binaries.
- The APIs change often; pin versions.

**Rejected:**
- The TypeScript compiler API: accurate but slow and memory-heavy. It is used as the test oracle instead.
- Babel and SWC: slower or without a resolver.
- tree-sitter for JS: weaker module semantics.
- Regex: inaccurate.

## ADR-004 · Our own versioned graph format (RGF v1)
**Status:** Accepted · 2026-11-28

**Context:** The engine, storage, viewer, CLI, MCP, and third parties all need the same data.

**Decision:**
- A documented JSON format with integer-indexed tuple edges, flag bitmasks, and a `version` field (05 §2).
- An engine compat number decides snapshot reuse.

**Consequences:**
- Small artifacts (~250 KB gzipped for 10,000 files) and a stable contract.
- Readers must use the provided helpers to look up paths.

**Rejected:** GraphML or DOT as the primary format (verbose, hard to type); a database graph store (unnecessary).

## ADR-005 · Postgres for metadata, Cloudflare R2 for graph artifacts
**Status:** Accepted · 2026-11-28

**Context:** Graph files are large, immutable, and downloaded by every map view. Egress fees and database bloat would hurt.

**Decision:**
- Supabase Postgres for rows.
- R2 (public and private buckets) behind `cdn.repomind.dev` for artifacts, with year-long immutable caching.

**Consequences:**
- Near-zero bandwidth cost and a fast CDN.
- One more vendor (Cloudflare), which we also use for DNS.

**Rejected:** Supabase Storage (egress limits on lower plans); graphs stored in Postgres `jsonb` (bloat, slow); Vercel Blob (cost at scale).

## ADR-006 · A Postgres job queue instead of BullMQ and Redis
**Status:** Accepted · 2026-11-28

**Context:** BullMQ needs a long-lived TCP Redis, which is one more system to run and pay for. Our job rate is modest (thousands a day).

**Decision:**
- A `jobs` table, claimed with `FOR UPDATE SKIP LOCKED`, woken by `LISTEN/NOTIFY` and a 5 s poll.
- Dedupe keys, priorities, heartbeats, and backoff (05 §6).

**Consequences:**
- One fewer moving part, and jobs are transactional with snapshot rows.
- Fine up to tens of thousands of jobs an hour; revisit beyond that.

**Rejected:** keeping BullMQ (extra infra); pg-boss (good, but our needs are small and specific); Supabase Queues/pgmq (less control over dedupe and priorities).

## ADR-007 · Drizzle ORM and a fresh snake_case schema
**Status:** Accepted · 2026-11-28

**Context:** The old schema used quoted PascalCase tables built for credits and AI reports, and the data access code was spread across several files (one over 1,600 lines). There are no production users to migrate.

**Decision:**
- New schema (05 §5) with Drizzle and SQL migrations in `packages/db`.
- The old `schema.sql` is archived.
- No data migration.

**Consequences:**
- Typed queries, clean names, migrations reviewed as SQL.
- Old local data is dropped.

**Rejected:** keep supabase-js with the old tables (wrong model); Prisma (heavier, worse with the serverless pooler); Kysely (fine, but Drizzle's schema-as-code suits us).

## ADR-008 · Keep NextAuth v4 with GitHub sign-in
**Status:** Accepted · 2026-11-28

**Context:** Sign-in works today with GitHub App user tokens and refresh handling.

**Decision:** Keep NextAuth v4 with JWT sessions. Revisit only if it blocks Next.js upgrades.

**Consequences:** No rewrite risk now; the library is in maintenance mode.

**Rejected:** Auth.js v5 or Better Auth now (time cost, no user benefit).

## ADR-009 · ELK layout, React Flow for interaction, our own SVG renderer
**Status:** Accepted · 2026-11-28

**Context:** Architecture maps need readable, layered layouts, smooth interaction, and identical static output for embeds and PRs.

**Decision:**
- `elkjs` (layered, compound nodes) computes positions everywhere.
- `@xyflow/react` renders the interactive map.
- `@repomind/render` writes SVG, Mermaid, and DOT from the same layout.

**Consequences:**
- Consistent look and deterministic layouts.
- React Flow (DOM-based) limits us to about 600 visible nodes, which folders-first design respects.

**Rejected:**
- d3-force: hairballs, not deterministic.
- Cytoscape and Sigma.js: weaker at custom React UI, though WebGL is in the parking lot for huge views.
- A headless browser for static images: slow and heavy.

## ADR-010 · Vercel for web, one Hetzner VPS with Docker for the worker
**Status:** Accepted · 2026-11-28

**Context:** Analysis needs CPU, memory, disk, and minutes of runtime, which serverless platforms limit. One person must be able to run it cheaply.

**Decision:**
- Web on Vercel.
- The worker as a Docker container on a Hetzner VPS, deployed by GitHub Actions over SSH.

**Consequences:**
- About $5–10 a month for compute.
- We patch one server ourselves (07 T19).

**Rejected:** Fly.io or Railway (fine, but pricier for the same RAM); running analysis in Vercel functions (time and memory limits); Kubernetes (overkill).

## ADR-011 · Vitest and Playwright, with golden-file fixtures
**Status:** Accepted · 2026-11-28

**Context:** The current tests use `node:test`. We need snapshots, workspaces, and browser tests.

**Decision:**
- Vitest for unit and integration tests in every package (golden graph files, SVG snapshots).
- Playwright and axe for end-to-end and accessibility tests.
- The existing tests are migrated when their code moves.

**Consequences:** One test runner for the whole repo.

**Rejected:** staying on `node:test` (weaker snapshots and DX); Jest (slower with ESM and TypeScript).

## ADR-012 · Licenses: MIT for packages, AGPL-3.0 for the hosted apps
**Status:** Proposed. Confirm before RM-1101.

**Context:** We want maximum adoption of the engine and tools, while discouraging closed clones of the hosted service.

**Decision:**
- `packages/*` (core, layout, render, viewer, cli, mcp, …) and the extensions: MIT.
- `apps/web` and `apps/worker`: AGPL-3.0.

**Consequences:**
- Anyone can use the engine anywhere.
- A modified hosted copy must publish its source.
- Two licenses in one repo need clear `LICENSE` files per folder.

**Rejected:**
- MIT everywhere: simplest, but allows closed hosted clones. This is a fine fallback if the AGPL feels heavy.
- BSL or source-available: discourages contributors.

## ADR-013 · Store graphs, never source code
**Status:** Accepted · 2026-11-28

**Context:** Storing code creates privacy, licensing, and cost problems.

**Decision:**
- Source is downloaded only into a temp folder for analysis, then deleted.
- The viewer's source peek fetches from `raw.githubusercontent.com` in the user's browser (public repos only).

**Consequences:**
- Strong privacy story and low storage use.
- No source peek for private repos on the web (the CLI and VS Code have local files).

**Rejected:** caching file contents for a faster peek.

## ADR-014 · PostHog (cookieless for anonymous users), no telemetry in local tools
**Status:** Accepted · 2026-11-28

**Context:** We must measure the funnel and retention without a cookie banner and without spying on developers' machines.

**Decision:**
- PostHog Cloud.
- Anonymous visitors tracked without persistent identifiers; signed-in users identified by internal id.
- No analytics in the CLI, MCP server, or extensions; adoption is measured by downloads and installs.

**Consequences:** Retention charts only for signed-in users.

**Rejected:** Google Analytics (privacy); anonymous telemetry in the CLI (trust cost).

## ADR-015 · URLs mirror GitHub; app-only multi-segment routes live under `/-/`
**Status:** Accepted · 2026-11-28

**Context:** The URL swap only works if our paths match GitHub's. A static route like `/docs/intro` would hide a real repository called `docs/intro`.

**Decision:**
- `/{owner}/{repo}` and GitHub-style sub-paths (`tree`, `blob`, `commit`, `compare`, `pull`).
- Our own two-or-more-segment pages go under `/-/` (05 §10.2).
- No owner pages at `/{owner}`.

**Consequences:** A few slightly unusual URLs (`/-/docs/...`), but no collisions, ever.

**Rejected:** a subdomain for maps (breaks the "just swap the domain" trick).

## ADR-016 · Free first; billing waits for a gate
**Status:** Accepted · 2026-11-28

**Context:** Growth and trust matter more than early revenue. Billing code is a distraction.

**Decision:**
- Everything is free at launch, with fair-use limits.
- Paid plans are designed in S17 only after ≥ 1,000 weekly active users (or 300 active connected repos) and ≥ 30 explicit requests for private or team features.
- The old Razorpay and credits code is deleted.

**Consequences:** No revenue during the first months; costs are kept at about $30–60 a month (08 §10).

**Rejected:** a credits system (friction, an old model).

## ADR-017 · JavaScript and TypeScript first, Python second, via tree-sitter later
**Status:** Accepted · 2026-11-28

**Context:** Most GitHub web projects and most vibe-coded apps are JS/TS. Every language needs its own resolver to be accurate.

**Decision:**
- v1 supports only JS/TS, done well.
- Python is next (S16), using `web-tree-sitter` behind the same adapter interface.
- After that, languages are prioritized by demand clicks.

**Consequences:** Some visitors see "not supported yet", but we collect demand data from them.

**Rejected:** many languages shallowly at launch (it breaks "computed, not guessed").

## ADR-018 · Git smart-HTTP `ls-refs` for ref resolution
**Status:** Accepted, pending RM-0006 · 2026-11-28

**Context:** Turning `main` into a commit SHA happens on almost every request. The REST API has a quota, and serverless functions have no `git` binary.

**Decision:** Implement git protocol v2 `ls-refs` with `fetch` (05 §10.3), with server-side ref-prefix filtering, in `@repomind/github`, for both web and worker.

**Consequences:**
- No REST quota used for the hottest path, and no `git` dependency.
- A small amount of protocol code to own and test.

**Rejected:** the REST commits API (quota); spawning `git ls-remote` (no binary on Vercel; it fetches every ref of huge repos).

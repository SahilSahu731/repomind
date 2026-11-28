# 03 · Architecture

## 1. Overview

RepoMind is one open-source **engine** (`@repomind/core`) that turns a folder of code into a dependency graph, plus the surfaces that run it:

- a hosted **web app** for maps, embeds, and GitHub integration;
- a **worker** that fetches repositories and runs the engine;
- **local tools**: CLI, MCP server, and VS Code extension, which run the engine on the user's machine;
- a **browser extension** that brings the hosted maps into github.com.

```mermaid
flowchart LR
  subgraph Users
    B["Browser"]
    GH["GitHub<br/>(PRs, READMEs, webhooks)"]
    DEV["Developer machine<br/>(CLI, MCP, VS Code)"]
  end
  subgraph Hosted
    WEB["apps/web<br/>Next.js on Vercel<br/>pages, API, webhooks, embeds"]
    WK["apps/worker<br/>Node on a VPS<br/>fetch + analyze"]
    DB[("Postgres<br/>Supabase")]
    R2[("Object storage<br/>Cloudflare R2 + CDN")]
  end
  B -- "maps, API" --> WEB
  B -- "graph JSON" --> R2
  GH -- "webhooks, image requests" --> WEB
  WEB -- "jobs, metadata" --> DB
  WK -- "claim jobs, results" --> DB
  WK -- "tarballs, API" --> GH
  WK -- "upload graphs" --> R2
  WEB -- "read graphs" --> R2
  WK -- "PR comments, checks" --> GH
  DEV -- "runs @repomind/core locally, nothing uploaded" --> DEV
```

## 2. Technical principles

1. **Deterministic core.** `@repomind/core` is pure. The same files and engine version always give the same graph. Only `source.analyzedAt` differs.
2. **One engine everywhere.** Hosted analysis, the CLI, the MCP server, and the VS Code extension all call the same `analyze()`. The viewer is one React package used by web, CLI, and VS Code.
3. **Cache by content.** A snapshot is identified by *(repository, commit SHA, engine compat)*. If it exists, we never analyze again. Artifacts are immutable and cached forever on the CDN.
4. **Never execute repository code.** No `npm install`, no build, no git hooks (we download tarballs, not clones). We only read files.
5. **Store graphs, not code.** We keep file paths and import edges; source is peeked live from GitHub by the user's browser (ADR-013).
6. **Boring infrastructure.** Postgres for everything that can be Postgres, including the job queue (ADR-006). One worker box. Add parts only when a measured limit forces it.
7. **Small public surface.** A versioned API (`/api/v1`), a versioned graph format, versioned rules files.
8. **Free to run.** No AI API costs. Plain compute, generous CDN caching, and free tiers until traffic says otherwise (08 §10).

## 3. Monorepo layout

pnpm workspaces plus Turborepo (ADR-002). Deployable things live in `apps/`; libraries live in `packages/`.

```
repomind/
├── apps/
│   ├── web/                 # Next.js 16: marketing, map viewer pages, /api, webhooks, embeds
│   ├── worker/              # Node service: job loop, repo fetching, analysis, PR reviews
│   ├── extension/           # Browser extension (MV3, Vite + crxjs). Moved in S01, rebuilt in S14
│   └── vscode/              # VS Code extension (created in S14)
├── packages/
│   ├── core/                # @repomind/core: scan, parse, resolve, graph, metrics, queries, diff, rules
│   ├── layout/              # @repomind/layout: folder aggregation + ELK layout (browser and Node)
│   ├── render/              # @repomind/render: SVG, Mermaid, DOT, PNG, badges (pure string output)
│   ├── viewer/              # @repomind/viewer: the React map component and its state
│   ├── ui/                  # @repomind/ui: design tokens + React primitives (02-design-system)
│   ├── db/                  # @repomind/db: Drizzle schema, migrations, queries, job queue (server-only)
│   ├── storage/             # @repomind/storage: artifact store on R2/S3 (server-only)
│   ├── github/              # @repomind/github: URL parsing (isomorphic) + App auth, API client, webhooks (server-only subpath)
│   ├── cli/                 # repomind: the CLI (created in S13)
│   ├── mcp/                 # @repomind/mcp: the MCP server (created in S13)
│   └── config/              # shared tsconfig, ESLint, and Prettier configs
├── supabase/                # local Supabase config; legacy schema archived in supabase/legacy/
├── scripts/                 # one-off scripts (env bootstrap, seeding featured repos)
├── roadmap/                 # this folder
├── .github/                 # CI workflows, issue and PR templates
├── .repomind.yml            # our own architecture rules (dogfooding, enforced from S12)
├── package.json             # workspace root: scripts only, no app code
├── pnpm-workspace.yaml
└── turbo.json
```

### 3.1 What each part does

| Part | Responsibility | Runs on | Published? |
|---|---|---|---|
| `apps/web` | Pages (landing, explore, map, PR diff, embed builder, dashboard, docs, legal), `/api/v1`, GitHub webhook and install routes, embed/badge SVGs, OG images, auth | Vercel | No |
| `apps/worker` | Claims jobs from Postgres; resolves refs; downloads and extracts tarballs; runs the engine in a child process; uploads artifacts; posts PR comments and checks; scheduled jobs | Docker on a VPS | No |
| `apps/extension` | GitHub page integration (map button, file panel, PR summary) using the public API | User's browser | Chrome, Firefox, and Edge stores |
| `apps/vscode` | Dependencies view, map webview, rule diagnostics; runs the engine locally | User's editor | VS Code Marketplace, Open VSX |
| `@repomind/core` | `analyze()`, graph format types and schema, language adapters (JS/TS first), queries, diff, rules evaluation | Anywhere Node runs | npm (MIT) |
| `@repomind/layout` | Folder aggregation, choosing what is visible, ELK layout; works in a Web Worker and in Node | Browser, Node | npm (MIT) |
| `@repomind/render` | Static outputs: SVG (embeds, OG), Mermaid (PR comments), DOT, PNG via resvg, badges | Node (browser for SVG/Mermaid) | npm (MIT) |
| `@repomind/viewer` | React map: canvas, panels, search, path finder, outline view, URL state | Browser | Internal (bundled into CLI and VS Code) |
| `@repomind/ui` | Tokens, Tailwind theme, primitives (Button, Input, Dialog…) | Browser | Internal |
| `@repomind/db` | Typed database access, migrations, job queue primitives | Server | Internal |
| `@repomind/storage` | Put, get, and sign artifacts; key scheme; compression | Server | Internal |
| `@repomind/github` | `parseGitHubUrl` (isomorphic); `@repomind/github/server` for App JWT, installation tokens, REST with ETags, webhook signature checks | Browser + server | Internal |
| `repomind` (CLI) | `repomind`, `check`, `export`, `diff`, `init`; serves the viewer locally | Developer machine, CI | npm (MIT) |
| `@repomind/mcp` | MCP tools over stdio; incremental re-analysis on file changes | Developer machine | npm (MIT) |
| `@repomind/config` | Base `tsconfig` files, ESLint flat configs, Prettier config | Build time | Internal |

**Internal packages** (viewer, ui, db, storage, github, config) export TypeScript source directly and are compiled by whoever uses them ("just-in-time" packages; `transpilePackages` in Next.js). **Published packages** (core, layout, render, cli, mcp) build to `dist/` with ESM and type declarations.

## 4. Dependency rules between packages

```mermaid
flowchart TB
  core["@repomind/core"]
  layout["@repomind/layout"] --> core
  render["@repomind/render"] --> layout
  render --> core
  viewer["@repomind/viewer"] --> layout
  viewer --> render
  viewer --> core
  viewer --> ui["@repomind/ui"]
  web["apps/web"] --> viewer
  web --> db["@repomind/db"]
  web --> storage["@repomind/storage"]
  web --> github["@repomind/github"]
  web --> render
  worker["apps/worker"] --> core
  worker --> render
  worker --> db
  worker --> storage
  worker --> github
  cli["repomind (CLI)"] --> viewer
  cli --> render
  mcp["@repomind/mcp"] --> core
  vscode["apps/vscode"] --> viewer
  vscode --> core
  ext["apps/extension"] --> github
  ext --> ui
```

Rules, enforced by ESLint `no-restricted-imports` from S01 and by our own `.repomind.yml` from S12:

1. Nothing imports from `apps/*`.
2. `core`, `layout`, `render`, and `ui` never import `db`, `storage`, `github/server`, Next.js, or anything that needs secrets or network access.
3. `core` has no internal dependencies.
4. Only `db` talks to Postgres, and only `storage` talks to R2.
5. Import other packages only through their public entry points (`@repomind/core`, `@repomind/github/server`); never use deep paths into `src/`.
6. Browser code never imports `@repomind/github/server`, `db`, or `storage`. Each of these has an `import "server-only"` guard.

## 5. Tech stack

| Layer | Choice | Why | Decision |
|---|---|---|---|
| Language | TypeScript (strict) on Node.js 22 LTS | One language for engine, web, worker, and tools | — |
| Package manager and tasks | pnpm 10 workspaces + Turborepo 2 | Fast, strict about dependencies, cached tasks | ADR-002 |
| JS/TS parsing | `oxc-parser` | Very fast Rust parser with module records (imports and exports) built in | ADR-003 |
| Module resolution | `oxc-resolver` + our own rules for workspaces, aliases, and externals | Implements Node and TypeScript resolution, including tsconfig `paths` and `extensionAlias` | ADR-003 |
| Later languages | `web-tree-sitter` with WASM grammars (Python first) | One portable parser for many languages, runs in Node and browsers | ADR-017 |
| Graph format | Our own versioned JSON (RepoMind graph format v1) | Small, stable, documented; others can build on it | ADR-004 |
| Layout | `elkjs` (layered algorithm, compound nodes) | Deterministic, readable architecture-style layouts; runs in a Web Worker | ADR-009 |
| Interactive rendering | `@xyflow/react` (React Flow 12) | Mature pan/zoom/custom nodes; fine up to ~600 visible nodes, which our folders-first approach guarantees | ADR-009 |
| Static rendering | Our SVG renderer + `@resvg/resvg-js` for PNG + Mermaid text | Same look everywhere; no headless browser | ADR-009 |
| Web framework | Next.js 16 (App Router, Turbopack), React 19 | Already in use; route handlers, caching, OG images | — |
| Styling | Tailwind CSS 4 + CSS variables from `@repomind/ui` | Already in use | — |
| Client state and data | zustand (viewer state), TanStack Query (polling, API calls) | Already in use, small | — |
| Auth | NextAuth v4 with GitHub (the GitHub App's OAuth credentials), JWT sessions | Already works; switching costs time with no user benefit now | ADR-008 |
| Database | Postgres on Supabase (direct SQL, no Supabase client in the browser) | Already set up; RLS on as a safety net | ADR-005 |
| DB access | Drizzle ORM + drizzle-kit migrations, `postgres` (postgres.js) driver | Typed queries, SQL-first migrations | ADR-007 |
| Job queue | Postgres table with `FOR UPDATE SKIP LOCKED` + `LISTEN/NOTIFY` | Removes Redis and BullMQ; one less system | ADR-006 |
| Artifact storage | Cloudflare R2 (S3 API) behind a custom CDN domain | No egress fees; immutable caching | ADR-005 |
| Rate limiting | Upstash Redis REST + `@upstash/ratelimit` (in-memory fallback in dev) | Already in use, serverless friendly | — |
| Validation | zod v4 | Schemas for API input, env vars, rules files, graph format | — |
| Logging | pino (JSON) in worker; structured `console` wrapper in web | Searchable logs | — |
| Errors | Sentry (web and worker) | Already in use | — |
| Product analytics | PostHog Cloud, cookieless for anonymous visitors | Funnels and retention charts on a free tier | ADR-014 |
| Email | Resend | Already a dependency; free tier fits the digest | — |
| Tests | Vitest (unit and integration), Playwright (E2E) | Fast, snapshot files, one runner for all packages | ADR-011 |
| CI and releases | GitHub Actions, Changesets, npm trusted publishing with provenance | Standard for open-source monorepos | — |
| Hosting | Vercel (web), Hetzner Cloud VPS with Docker (worker), Supabase, Cloudflare (R2, DNS, CDN) | Cheapest reliable setup that one person can run | ADR-010 |

Before using any of these libraries in a ticket, check the current version's docs. Several of them (oxc, MCP SDK, Next.js 16) change their APIs quickly.

## 6. Where things run

```mermaid
flowchart TB
  subgraph Cloudflare
    DNS["DNS"]
    CDN["cdn.repomind.dev<br/>R2 public bucket"]
    R2P["R2 private bucket"]
  end
  subgraph Vercel
    NEXT["apps/web<br/>serverless functions + edge cache"]
  end
  subgraph Hetzner["Hetzner VPS (2 vCPU, 4–8 GB)"]
    W1["worker container<br/>concurrency 2"]
  end
  subgraph Supabase
    PG[("Postgres")]
  end
  subgraph SaaS["Other services"]
    UP["Upstash Redis<br/>rate limits"]
    SEN["Sentry"]
    PH["PostHog"]
    RS["Resend"]
  end
  NEXT --> PG
  NEXT --> UP
  NEXT --> R2P
  W1 --> PG
  W1 --> CDN
  W1 --> R2P
  NEXT --> SEN
  W1 --> SEN
  NEXT --> PH
  W1 --> RS
```

- The web app never runs analysis. It only enqueues jobs and reads results, so serverless time limits don't matter.
- The worker needs outbound access to GitHub, Postgres, R2, Sentry, and Resend, and nothing else.
- All hosted services have a free or near-free tier that covers launch (08 §10).

## 7. Where data lives

| Data | Store | Notes |
|---|---|---|
| Users, installations, repositories, snapshots (metadata), jobs, settings, follows, tours | Postgres | Schema in 05 §5 |
| Graph artifacts of public repositories | R2 public bucket, served from `cdn.repomind.dev` | Immutable, keyed by repo id, commit, and engine compat |
| Graph artifacts of private repositories | R2 private bucket | Served only through authenticated, short-lived signed URLs |
| Rendered embed SVGs | Vercel edge cache (and GitHub's image proxy) | Rendered on request from the graph; no separate storage |
| Rate-limit counters | Upstash Redis | Short-lived |
| Analytics events | PostHog | No private repo names or paths (05 §18) |
| Errors | Sentry | Scrubbed of tokens and emails |
| Source code | **Nowhere.** It is downloaded to a temp folder during analysis and deleted after. | ADR-013 |

## 8. Environments

| Environment | Web | Worker | Database | GitHub App | Purpose |
|---|---|---|---|---|---|
| **Local** | `pnpm dev` on localhost:3000 | `pnpm --filter worker dev` | Local Supabase (Docker) or the dev project | RepoMind Dev (webhooks via smee.io) | Daily development |
| **Preview** | Vercel preview per PR | The dev worker (same VPS, separate container) | Dev Supabase project | RepoMind Dev | Reviewing PRs, alpha testing |
| **Production** | Vercel production (`repomind.dev`) | Production worker | Prod Supabase project | RepoMind | Real users |

Secrets are never shared between dev and production. Details are in 08 §1.

## 9. Versioning

| Thing | Scheme | Bumped when |
|---|---|---|
| Graph format | `version: 1` field | A change breaks readers (new optional fields don't count) |
| Engine compat | Integer in `@repomind/core` (`ENGINE_COMPAT`) | Any change that alters the output for the same input (resolution fix, new edge kind). Old snapshots are then recomputed lazily (04 §3.2). |
| Published packages | SemVer via Changesets | Every release |
| Public API | URL prefix `/api/v1` | A breaking change (then `/api/v2`, and v1 lives on for 6 months) |
| Rules file | `version: 1` field | A breaking change in rule semantics |
| Extensions | SemVer, matching the store version | Every store release |
| Web and worker | Git SHA (continuous deploy) | Every merge to `main` |

## 10. From the current code to the new structure

The current repository was built for a different product (an AI-written report with credits). Here is what happens to each part. The refactor is done in S00 and S01; rewrites happen in the stage listed.

| Current path | Becomes | How | Stage |
|---|---|---|---|
| `src/app`, `src/components`, `public/`, `next.config.ts`, `postcss.config.mjs` | `apps/web/` | `git mv`, then fix paths | S01 |
| `src/proxy.ts` | `apps/web/src/proxy.ts` | Move; update the protected route list | S01, S07 |
| `src/lib/auth.ts`, `authCallback.ts` (+ tests), `src/types/next-auth.d.ts` | `apps/web/src/lib/auth/` | Move; switch to the new users table | S07 |
| `src/lib/github/app.ts` (JWT, installation tokens, webhook signature), `installState.ts`, `repositoryUrl.ts` (+ tests) | `packages/github` (URL parsing at root, App code under `server`) | Move and tidy; keep the tests | S01, S10 |
| `src/lib/secretBox.ts` | `packages/github/src/server/secretBox.ts` | Move (encrypts user tokens) | S07 |
| `src/lib/services/cloner.ts` (+ test) | `apps/worker/src/fetch/` | **Delete** in S00 (it is part of the old pipeline). RM-0504 rewrites it, reusing its safety ideas (codeload/API tarballs, size caps, timeouts) from the `legacy-v0` tag | S00 → S05 |
| `src/lib/services/parser.ts`, `graphBuilder.ts` (regex), `entryDetector.ts`, `techDetector.ts` | `packages/core` | **Delete** in S00; **replaced** by the oxc-based engine. Read the ignore lists and tech detection from the tag for ideas | S00 → S02 |
| `src/lib/queue.ts`, `queueConnection.ts`, `redis.ts`, `src/worker.ts` (BullMQ), `services/processAnalysisJob.ts` | `packages/db` queue + `apps/worker` | **Delete** in S00; **replaced** by the Postgres queue | S00 → S04, S05 |
| `src/lib/supabaseDb.ts`, `src/lib/github/db.ts`, `localWorkspaceDb.ts`, `localFileLock.ts`, `db.ts` | `packages/db` | **Kept** only so sign-in keeps working against the legacy database; deleted when sign-in moves to the new schema (RM-0701) and the GitHub App code is ported (S10). The local JSON database mode is dropped (local dev uses Postgres in Docker) | S04 (new) → S07, S10 (old removed) |
| `src/lib/ratelimit.ts`, `errors.ts`, `api.ts`, `cors.ts`, `env.ts` (+ test) | `apps/web/src/lib/` | Move; update the error codes to 05 §9.4 | S01, S06 |
| `src/instrumentation*.ts` (Sentry) | `apps/web/` | Move | S01 |
| `src/components/auth/*`, `(auth)/login` | `apps/web` | Keep and restyle with tokens | S07 |
| `src/app/(home)/*` legal and status pages, `Navbar`, `Footer`, `BrandMark` | `apps/web` | Keep the structure; rewrite content and styles | S08 |
| `supabase/schema.sql` | `supabase/legacy/schema.sql` | Archive; new migrations live in `packages/db/migrations` | S04 |
| `scripts/bootstrap-github-env.mjs` | `scripts/` | Keep; update the env names | S10 |
| `extension/` | `apps/extension/` | Move in S01; rebuild features in S14 | S01, S14 |
| `src/lib/ai.ts`, `services/analyzer.ts`, `services/contributionScore.ts`, `api/ext/chat`, `api/ext/compare` | — | **Delete** (no AI in the product) | S00 |
| `src/lib/creditBalance.ts`, `razorpay.ts`, `config/plans.ts`, `validations/payment.ts`, `api/user/balance`, `(user)/user/billing` | — | **Delete** (free product; billing is S17) | S00 |
| `(demo)/demo`, `components/demo`, `lib/demo` | — | **Delete** (replaced by real maps of featured repos) | S00 |
| `components/landing/*` (old sections), `components/report/*`, `components/workspace/*` | — | **Delete**; new versions are built in S06 and S08 | S00 |
| `api/ext/*` (auth, analyze, results, status), `extensionAuth.ts` | — | **Delete**; the new extension uses the public API without auth | S00 |
| `tailwind.config.js` | — | **Delete** (unused by Tailwind v4) | S00 |
| `extension/dist`, `extension/dist-dev`, `*.zip`, `tsconfig.tsbuildinfo` | — | **Untrack** and add to `.gitignore` | S00 |
| `STANDARDS.md` | `roadmap/06-engineering-standards.md` | Replace (keep the API envelope and error-code idea) | S00 |

## 11. Scaling path

| Stage of growth | Signal | Change |
|---|---|---|
| Launch | ≤ 2,000 new analyses a day | One worker (concurrency 2), featured repos precomputed, CDN for everything immutable |
| 10× | Queue wait p90 > 60 s, or CPU > 70% sustained | Add a second worker box (the queue already supports many workers); split priorities so interactive jobs never wait behind precompute |
| 10× web | Vercel function usage near the plan limit | Move embeds to longer `s-maxage`; precompute embed SVGs on snapshot ready |
| Big repos | Many "too large" results for popular repos | A dedicated big-repo worker with more memory and higher limits for featured repos |
| 100× | Postgres CPU or connection limits | Supabase plan upgrade, read replica for public reads, archive old jobs monthly |
| Paid private | Private analyses become most of the load | Per-plan worker pools and per-installation fairness limits |

Never scale ahead of a measured signal (README rule 7).

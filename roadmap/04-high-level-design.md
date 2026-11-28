# 04 · High-level design

How each part of RepoMind works and how the parts talk to each other. Exact formats, tables, and endpoints are in [05-low-level-design.md](05-low-level-design.md).

## 1. System context

```mermaid
flowchart LR
  Visitor(["Visitor / developer"]) -->|"opens maps, embeds builder, dashboard"| RM["RepoMind"]
  Agent(["AI coding agent"]) -->|"MCP tools (local)"| Local["RepoMind local tools<br/>CLI · MCP · VS Code"]
  Dev(["Developer"]) --> Local
  RM -->|"tarballs, metadata, PR comments, checks"| GitHub[("GitHub")]
  GitHub -->|"webhooks: push, pull_request, installation"| RM
  GitHub -->|"README image requests via its image proxy"| RM
  Reader(["README reader"]) --> GitHub
```

## 2. Containers

```mermaid
flowchart TB
  subgraph Web["apps/web (Vercel)"]
    Pages["Pages<br/>landing, explore, map, PR diff, dashboard, docs"]
    API["/api/v1<br/>repos, snapshots, jobs, files, compare, me"]
    Hooks["/api/github/*<br/>webhook, install"]
    Assets["embed.svg, badge.svg, OG images"]
  end
  subgraph Worker["apps/worker (VPS)"]
    Loop["Job loop<br/>claim → run → finish"]
    Fetch["Fetcher<br/>ls-remote, tarball, extract"]
    Analyzer["Analyzer child process<br/>@repomind/core"]
    PR["PR reviewer<br/>diff, comment, check"]
    Sched["Scheduler<br/>featured refresh, cleanup, digest"]
  end
  DB[("Postgres")]
  Store[("R2 + CDN")]
  Pages --> API
  API --> DB
  Hooks --> DB
  Assets --> Store
  Loop --> DB
  Loop --> Fetch --> Analyzer
  Analyzer --> Store
  PR --> Store
  Sched --> DB
```

## 3. Subsystems

### 3.1 Analysis engine (`@repomind/core`)

**Purpose:** turn a folder into a `RepoGraph`. It is pure and deterministic, with no network access.

```mermaid
flowchart LR
  A["Discover files<br/>ignores, .gitignore, limits"] --> B["Classify<br/>language, kind"]
  B --> C["Project context<br/>package.json, workspaces,<br/>tsconfig chains, frameworks,<br/>.repomind.yml analysis hints"]
  C --> D["Extract imports<br/>oxc-parser, parallel workers"]
  D --> E["Resolve specifiers<br/>relative, paths, aliases,<br/>workspaces, externals"]
  E --> F["Build graph<br/>nodes, edges with flags"]
  F --> G["Enrich<br/>cycles, entry points,<br/>orphans, barrels"]
  G --> H["Serialize<br/>sorted, validated"]
```

- **Language adapters** do the extracting and resolving for each language (JS/TS in v1, Python in S16). The pipeline around them is shared.
- **Parallelism:** files are parsed in a worker pool (`os.availableParallelism() − 1`, at least 1). Resolution runs in the main thread because the resolver keeps a cache.
- **Limits** stop work early and mark the graph `truncated` (05 §3.12).
- **Diagnostics** record what the engine could not understand (unresolved imports, parse errors). The viewer surfaces them, and the accuracy benchmark tracks them.
- **Queries** (`neighbors`, `shortestPath`, `impact`), **diff**, and **rules** are separate modules over the same graph. They are used by the viewer, the worker, the CLI, and the MCP server.

### 3.2 Snapshot service

A **snapshot** is the result of analyzing one repository at one commit with one engine compat number.

```mermaid
stateDiagram-v2
  [*] --> queued: ensureSnapshot()
  queued --> running: worker claims job
  running --> ready: graph uploaded
  running --> failed: error (code recorded)
  running --> queued: worker died (heartbeat lost) and attempts left
  failed --> queued: retry allowed (temporary error, after cool-down)
  ready --> [*]
```

`ensureSnapshot(repo, ref)` is the one entry point used by pages, the API, embeds, webhooks, and the scheduler:

1. Resolve `ref` to a commit SHA (cached; 05 §10.3).
2. If a `ready` snapshot exists for *(repo, sha, compat)*, return it.
3. If one is `queued` or `running`, return it together with its job (deduplicated).
4. If one `failed` with a **permanent** error (too large, unsupported, empty), return the failure; do not retry until the compat number changes or 7 days pass.
5. Otherwise insert the snapshot (`queued`) and a `snapshot` job, with a priority that depends on who is waiting (05 §6.3).

The page also asks for the **latest ready snapshot of the repository at any commit**, so it can show something at once while the new one builds (stale-while-revalidate). Old-compat snapshots are served the same way while a recompute runs at low priority.

### 3.3 Job system

- One `jobs` table. Workers claim with `FOR UPDATE SKIP LOCKED`, so many workers never take the same job.
- `LISTEN/NOTIFY` wakes idle workers instantly; a 5 s poll is the fallback.
- **Deduplication:** a unique index on `dedupe_key` for active jobs. Asking twice returns the same job.
- **Priorities:** someone waiting on a page > PR review > default-branch push > embed refresh > featured precompute > maintenance.
- **Heartbeats** every 10 s. A running job without a heartbeat for 2 minutes is put back in the queue (or failed if out of attempts).
- **Retries:** only for temporary errors (network, GitHub 5xx, timeouts in fetch), with backoff of 30 s, 60 s, 120 s. Permanent errors fail at once.
- Job kinds: `snapshot`, `pr_review`, `repo_sync`, `featured_refresh`, `cleanup`, `installation_purge`, `digest` (05 §6.2).

### 3.4 Fetching repositories

| Need | Public repo | Private repo (app installed) |
|---|---|---|
| Resolve ref → SHA | git smart-HTTP `ls-refs` (what `git ls-remote` does; no API quota used) | Same, with the installation token as basic-auth password |
| Metadata (id, default branch, stars, private flag) | REST with our own installation token and **ETags** (a 304 doesn't count against the rate limit), refreshed at most daily | REST with the installation token |
| Files | `codeload.github.com/{owner}/{repo}/tar.gz/{sha}` | `GET /repos/{owner}/{repo}/tarball/{sha}` with the installation token |

**GitHub API budget:** most work uses ls-remote and codeload, which don't touch the REST quota. REST calls use conditional requests. When a signed-in user starts an analysis, their own user token can be used for metadata, which spreads the load. On a 403 or 429 with `retry-after`, jobs back off and do not hammer the API.

Extraction streams the tarball and filters as it goes: it drops the top folder, skips ignored folders, links, devices, unsafe paths, and huge files, and stops at the file limit. Nothing is ever executed.

### 3.5 Map viewer (`@repomind/viewer`)

```mermaid
flowchart LR
  P["Page server component<br/>snapshot meta, SEO text"] --> L["Viewer (client)"]
  L -->|"fetch graph JSON (CDN, gzip)"| G["Graph store<br/>(zustand)"]
  G --> X["Index<br/>adjacency, path → id"]
  X --> AG["Aggregate visible graph<br/>@repomind/layout"]
  AG -->|"postMessage"| WW["Layout Web Worker<br/>ELK"]
  WW --> C["Canvas<br/>React Flow custom nodes"]
  G --> S["Side panel, search,<br/>path finder, outline"]
  U["URL query state"] <--> G
```

- **Progressive disclosure:** the initial view picks the folder depth where 40–60 boxes are visible. Expanding a folder replaces its box with its children. Focus mode shows one file and its neighbors up to depth N.
- **The layout runs off the main thread** in a Web Worker with ELK; results are cached per visible-set key, so going back is instant.
- **State lives in the URL** (05 §10.4), so links, back/forward, and tours reproduce the exact view.
- **Source peek** fetches file text from `raw.githubusercontent.com/{owner}/{repo}/{sha}/{path}` in the browser (public repos only). CSP allows that origin for `connect-src` only.
- **Same component everywhere:** the web passes a graph URL; the CLI and VS Code pass a graph object. A small host adapter handles "open file" (GitHub link vs. local editor).

### 3.6 Embeds and badges

- `embed.svg` and `badge.svg` are route handlers. They find the latest ready snapshot of the default branch (or the `ref` parameter), load the graph from R2 (with an in-memory LRU per server instance), aggregate to folder level, lay it out with ELK in Node, and render SVG with `@repomind/render`.
- **Caching:** `Cache-Control: public, max-age=300, s-maxage=300, stale-while-revalidate=86400` and an `ETag` based on snapshot id plus options. GitHub's image proxy respects these headers.
- **Freshness:** at most once per 10 minutes per repo, an embed request checks the head SHA with ls-remote and calls `ensureSnapshot` if it moved (priority: embed refresh). With the app installed, a push webhook does this right away.
- **First request ever:** we return a placeholder SVG ("Map is being generated…") with `max-age=60` and start the analysis.

### 3.7 GitHub App and PR maps

**Install flow:** a signed-in user clicks **Install** → `/api/github/install/start` creates a CSRF-safe state → GitHub → setup URL callback → we verify the state, store the installation, link it to the user, and sync its repositories.

**Webhook processing:**
1. Verify the HMAC signature on the raw body.
2. Insert the delivery id (a duplicate means we already handled it, so ack and stop).
3. Do only cheap work in the request: upsert rows and enqueue jobs.
4. Respond within 1 second.

**PR review pipeline:**

```mermaid
flowchart LR
  E["pull_request event<br/>opened / synchronize /<br/>reopened / ready_for_review"] --> S{"Settings allow?<br/>not draft?"}
  S -- no --> X["skip (record reason)"]
  S -- yes --> J["pr_review job"]
  J --> MB["merge base SHA<br/>(compare API)"]
  MB --> SN["ensure snapshots:<br/>merge base + head"]
  SN --> D["diffGraphs + changed files<br/>+ impact + new rule violations"]
  D --> R["render comment (Markdown + Mermaid)<br/>+ check summary"]
  R --> C["create or edit the sticky comment"]
  R --> K["complete the check run"]
```

- **Base = merge base** of the PR, so changes on the base branch don't show up as PR changes.
- The worker starts a check run as `in_progress` right away, so the PR shows that RepoMind is working.
- **Comment mode `on_change`** (default): post only when structure changed (new or removed internal edges, packages, cycles, rule violations, or added or removed files). The check run is always completed.
- **Sticky comment:** one per PR, found by stored id and a hidden marker. If a user deleted it, we don't post again on that PR.
- **Too large or unsupported:** one short comment once per PR (if comments are on) explaining why, and a neutral check.

### 3.8 Diff engine

`diffGraphs(base, head)` compares by **path**, because indices differ between graphs. It returns:
- added and removed files;
- added and removed internal edges (type-only edges are counted separately);
- packages added and removed (repo-wide and per file);
- new and resolved cycles (keyed by their sorted member paths);
- fan-in jumps;
- the touched areas.

For PRs we also take the list of changed files from GitHub. Those files get the amber "changed" marker, and their **impact** (everything that depends on them, plus affected entry points) goes into the comment as the blast radius.

### 3.9 Rules engine

- `.repomind.yml` (05 §12) is read from the analyzed commit. An invalid file never fails the analysis: it produces a diagnostic with a line number, and rules are skipped.
- `evaluateRules(graph, rules)` returns violations, each with a stable key (rule id + from + to, or rule id + cycle members).
- In PRs and in `repomind check --base`, only violations whose key is not present at the base are reported. Old problems never block new work.

### 3.10 Accounts and auth

- NextAuth v4 with the GitHub provider, using the GitHub App's OAuth client. User-to-server tokens expire after 8 hours and refresh with a refresh token; both are stored encrypted (AES-256-GCM, `secretBox`).
- JWT session cookie (httpOnly, secure, SameSite=Lax) that carries the user id and GitHub id.
- `proxy.ts` guards `/dashboard`, `/settings`, and private `/-/` routes. Map pages are public.
- **Private repo access check:** to view a private map or PR diff, the user must be signed in and GitHub must confirm they can read the repo (`GET /repos/{owner}/{repo}` with their token, cached 10 minutes).

### 3.11 Local tools (CLI, MCP, VS Code)

```mermaid
flowchart LR
  FS["Working tree"] --> Core["@repomind/core analyze()<br/>mode: local (import sites on)"]
  Core --> Graph["Graph in memory"]
  FS -- "file watcher (debounced 300 ms)" --> Inc["Incremental update<br/>re-parse changed files,<br/>re-resolve their imports"]
  Inc --> Graph
  Graph --> CLI["CLI: local server + static viewer,<br/>check, export, diff"]
  Graph --> MCP["MCP: tools over stdio"]
  Graph --> VS["VS Code: tree view, webview,<br/>diagnostics"]
```

- Everything runs on the user's machine; nothing is uploaded and there is no telemetry (ADR-014).
- **Incremental updates:** when a file changes, re-extract that file, re-resolve its specifiers, and replace its outgoing edges. When files are added or deleted, re-resolve the unresolved specifiers that might now match. A full rebuild runs if `package.json`, a `tsconfig`, or `.repomind.yml` changes.
- `repomind diff <base>` exports the base tree with `git archive <base> | tar -x` into a temp folder, so the user's working copy is never touched.

### 3.12 Browser extension

A content script on `github.com` detects the page type (repo home, tree, blob, PR) from the URL and the DOM, and handles GitHub's client-side navigation. It talks to the background service worker, which calls the public API (`/api/v1/repos/.../files`, `/compare`). It never sends anything for repos that show GitHub's "Private" label. The file panel loads on click by default (05 §15).

### 3.13 Notifications (weekly digest)

A weekly `digest` scheduler job finds users with follows and digest enabled, and enqueues one `digest` job per user. Each job:
1. diffs, per followed repo, the default-branch snapshot from the last digest with the current one;
2. keeps only notable changes;
3. renders the email;
4. sends it through Resend, deduplicated by `(user, kind, period)` in `email_log`.

No changes means no email.

### 3.14 Observability and analytics

| Layer | Tool | What |
|---|---|---|
| Logs | pino JSON (worker), structured console (web) | Request and job ids, durations, error codes |
| Errors | Sentry | Exceptions with tags (`service`, `job_kind`, `error_code`, `engine_compat`) |
| Uptime and queue | `/api/health`, `worker_heartbeats`, SQL views (08 §5) | Alerts on missing heartbeats and queue depth |
| Product analytics | PostHog | Funnel and retention events (05 §18); cookieless for anonymous visitors |

## 4. Key flows

### 4.1 First visit to an uncached public repo

```mermaid
sequenceDiagram
  autonumber
  participant U as Browser
  participant W as Web
  participant DB as Postgres
  participant WK as Worker
  participant GH as GitHub
  participant R2 as R2/CDN
  U->>W: GET /honojs/hono
  W->>DB: find repository, resolve HEAD (cache miss)
  W->>GH: resolve HEAD → SHA (git smart-HTTP "ls-refs", no API quota)
  W->>DB: ensureSnapshot → insert snapshot + job (priority 100), NOTIFY
  W-->>U: page shell + "analyzing" state with job id
  WK->>DB: claim job (SKIP LOCKED)
  WK->>GH: download tarball for SHA
  WK->>WK: extract → analyze in child process (progress → jobs.progress)
  loop every second
    U->>W: GET /api/v1/jobs/{id}
    W-->>U: progress (step, counts)
  end
  WK->>R2: upload graph JSON (gzip, immutable)
  WK->>DB: snapshot ready, repository.latest_snapshot_id, job succeeded
  WK->>W: POST /api/internal/revalidate (tag for this repo)
  U->>W: GET /api/v1/jobs/{id} → succeeded + graph URL
  U->>R2: GET graph JSON (CDN)
  U->>U: aggregate → layout in Web Worker → render map
```

Ref resolution (in both web and worker) speaks git's smart-HTTP protocol v2 `ls-refs` command with plain `fetch` (05 §10.3). It is what `git ls-remote` does, without needing a `git` binary, and it filters refs on the server so huge repos stay fast.

### 4.2 Visit to a cached repo (fast path)

```mermaid
sequenceDiagram
  autonumber
  participant U as Browser
  participant W as Web (cached)
  participant R2 as CDN
  U->>W: GET /vercel/next.js
  W-->>U: cached HTML: header, stats, SEO text, graph URL
  U->>R2: GET graph JSON (CDN hit, immutable)
  U->>U: layout + render (≤ 2.5 s p75)
  Note over W: If the ref cache is older than 5 min, check the head SHA in the background.<br/>If it moved, ensureSnapshot and show the updating banner
```

### 4.3 PR opened → comment

```mermaid
sequenceDiagram
  autonumber
  participant GH as GitHub
  participant W as Web (webhook)
  participant DB as Postgres
  participant WK as Worker
  GH->>W: POST /api/github/webhook (pull_request.opened)
  W->>W: verify signature
  W->>DB: insert delivery (dedupe), enqueue pr_review (priority 80)
  W-->>GH: 202 Accepted (under 1 s)
  WK->>DB: claim pr_review
  WK->>GH: create check run (in_progress)
  WK->>GH: compare base...head → merge base SHA, changed files
  WK->>DB: ensure snapshots for merge base + head (run inline if missing)
  WK->>WK: diff + impact + rules → render Markdown + Mermaid
  WK->>GH: create or update the sticky comment
  WK->>GH: complete the check run (success / neutral / failure)
  WK->>DB: pr_reviews row = posted
```

### 4.4 README embed request

```mermaid
sequenceDiagram
  autonumber
  participant R as README reader
  participant C as GitHub image proxy
  participant W as Web (embed.svg)
  participant DB as Postgres
  R->>C: load image
  C->>W: GET /owner/repo/embed.svg?theme=dark (If-None-Match)
  W->>DB: latest ready snapshot (cached)
  alt ETag matches
    W-->>C: 304 Not Modified
  else
    W->>W: load graph (LRU/R2) → aggregate → ELK → SVG
    W-->>C: 200 SVG, max-age=300, ETag
  end
  opt head check older than 10 min
    W->>W: ls-refs HEAD, and if it moved → ensureSnapshot (priority 40)
  end
```

### 4.5 GitHub App installation

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant W as Web
  participant GH as GitHub
  participant DB as Postgres
  U->>W: click "Install GitHub App" (signed in)
  W->>W: create signed state (user id, nonce, expiry)
  W-->>U: redirect to github.com/apps/{slug}/installations/new?state=…
  U->>GH: choose repos, install
  GH-->>U: redirect to setup URL with installation_id and state
  U->>W: GET /api/github/install/callback
  W->>W: verify state belongs to this session
  W->>GH: GET installation (App JWT), verify the user can access it (user token)
  W->>DB: upsert installation, link user, sync repositories
  W->>DB: enqueue default-branch snapshots for the new repos (priority 60)
  W-->>U: redirect to /dashboard?installed=1
  GH->>W: webhook installation.created (handled idempotently)
```

### 4.6 MCP tool call (local)

```mermaid
sequenceDiagram
  autonumber
  participant A as AI agent
  participant M as @repomind/mcp (stdio)
  participant G as Graph in memory
  A->>M: tools/call repomind_impact { paths: ["src/lib/auth.ts"] }
  M->>G: impact(index, files)
  G-->>M: 42 dependents, 3 entry points
  M-->>A: text summary (≤ 200 lines) + structured JSON
  Note over M,G: The file watcher keeps the graph current as the agent edits files
```

## 5. Caching layers

| What | Where | Key | Lifetime / invalidation |
|---|---|---|---|
| Graph artifact | R2 + Cloudflare CDN + browser | repo id / sha / compat | Immutable, 1 year |
| Ref → SHA | Postgres `repository_refs` + in-memory LRU per instance | repo + ref | 5 min for branches, 1 h for tags, forever for full SHAs |
| Repository metadata | Postgres | repo | 24 h, refreshed with ETag |
| Map page HTML and data | Next.js `use cache` with `cacheTag('repo:{id}')` | repo + sha | Revalidated by the worker when a snapshot is ready |
| Embed and badge SVG | Vercel edge + GitHub image proxy | URL + snapshot ETag | `max-age=300`, `stale-while-revalidate=86400` |
| File-neighbors API (extension) | Vercel edge | repo + sha + path | `s-maxage=3600` for a pinned SHA, 300 for a branch |
| Explore list | Next.js `use cache` | filter | 1 h |
| Layouts | Viewer memory | visible-set key | Session |

Cache Components behavior (`use cache`, `cacheTag`, `revalidateTag`/`updateTag`) must be checked against `node_modules/next/dist/docs/` when implementing (AGENTS.md).

## 6. Consistency and idempotency rules

1. **Snapshots are unique** on *(repository, commit, compat)*. Concurrent requests for the same snapshot share one row and one job.
2. **Webhooks are processed at most once** per delivery id; handlers are also written to be safe if run twice.
3. **Job handlers are idempotent.** Re-running a finished `snapshot` job finds the ready snapshot and exits. Re-running a `pr_review` edits the same sticky comment.
4. **A snapshot is `ready` only after its artifact is fully uploaded**, in the same transaction that sets `latest_snapshot_id`.
5. **`latest_snapshot_id` only moves forward**: it is set when the snapshot's commit is the repository's current head, or newer than the current latest by commit date.
6. **External side effects** (comments, checks, emails) record their ids before or right after the call so retries edit rather than duplicate.

## 7. Failure modes

| Failure | What users see | Recovery |
|---|---|---|
| Worker down | New maps stay in "queued"; cached maps and embeds keep working | Heartbeat alert → restart container (08 §7.1) |
| Queue backlog | "Analyzing" takes longer; the progress card shows the queue position | Priorities protect interactive jobs; add a worker if it persists |
| GitHub API rate-limited | New metadata can be stale; analyses still work (codeload) | Back off per `retry-after`; ETags |
| GitHub down | New analyses fail with `UPSTREAM_UNAVAILABLE`; cached maps fine | Automatic retries with backoff |
| Analysis crash on a weird repo | "We couldn't map this repository," with a Retry button | Error captured in Sentry with the repo and commit; fix in the engine; compat bump |
| R2/CDN outage | Maps don't load ("Couldn't load map data. Retry.") | Wait for recovery; nothing to repair |
| Postgres outage | Pages show cached content; actions fail with a clear message | Supabase status; read-only messaging |
| Bad engine release | Wrong edges or crashes after deploy | Roll back the worker image; the old compat number's snapshots are still valid (08 §7.5) |
| Webhook endpoint down | PR comments late | GitHub retries for some failures; redeliver from the app settings page; `pr_review` jobs are idempotent |
| Abuse (mass analysis) | Rate-limit message | Per-IP and per-user limits, deny list, Cloudflare rules |

## 8. Capacity estimates (launch)

| Quantity | Estimate | Reasoning |
|---|---|---|
| Launch-day visitors | 20,000–50,000 | A good Show HN plus Reddit plus X |
| Share of views hitting cached repos | ≥ 70% | Featured repos are the ones posts link to |
| New analyses on launch day | 3,000–8,000 | ~15% of visitors try their own repo |
| Average analysis time | 10–20 s (median repo under 2,000 files) | oxc parses thousands of files per second; download dominates |
| Worker throughput | ~300–600 analyses/hour at concurrency 2 | 2 × 3,600 s ÷ ~15 s |
| Implication | A launch-day backlog is likely | Before launch: precompute 200+ repos, add a temporary second worker box for launch week (08 §12) |
| Artifact size | ~200 KB gzipped for 10,000 files | Tuple edges and short keys (05 §2) |
| Storage after 3 months | < 5 GB | Retention keeps the last 5 snapshots per repo (05 §8.3) |
| Postgres rows after 3 months | < 2 million | Jobs older than 30 days are deleted |

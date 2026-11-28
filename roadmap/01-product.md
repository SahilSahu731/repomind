# 01 · Product

## 1. Summary

RepoMind shows how a codebase is wired. Paste a GitHub URL, or swap `github.com` for `repomind.dev`, and get an interactive map of which files import which, computed from the real code. The same map shows up in every pull request, in your README, in your editor, and inside your AI coding agent.

- **Motto:** *See how code is really wired.*
- **Promise:** *Computed, not guessed.*

## 2. The problem

- **Reading code is most of the job, and a new repository is a wall of folders.** The file tree shows where files live, not how they connect. People open files at random until a picture forms.
- **AI coding makes code grow faster than anyone's understanding of it.** People ship projects they have never fully read, and lose track of what depends on what.
- **Pull requests hide structure.** Reviewers see changed lines, not what the change does to the architecture: a new dependency from UI to the database, a new circular import, a file that everything suddenly depends on.
- **AI agents edit files without knowing what depends on them,** so they break things they cannot see.
- **Today's tools either guess or need work.** AI-generated diagrams are often wrong, static, and cost money per diagram. Command-line graph tools need configuration, produce unreadable hairballs on real repos, and live outside GitHub. Enterprise tools are expensive and heavy to set up.

## 3. What RepoMind is

An exact, file-level dependency map of a codebase that you can explore and that stays up to date, everywhere developers already work.

| Surface | What you get | Account needed? |
|---|---|---|
| **Web (URL swap)** | Interactive map of any public repository | No |
| **README embed and badges** | A diagram that redraws itself when the code changes | No |
| **GitHub App** | An architecture summary and a check on every pull request | Install the app |
| **CLI** (`npx repomind`) | Local map, rule checks in CI, exports | No, runs locally |
| **MCP server** | Your AI agent can ask "what depends on this file?" and get the exact answer | No, runs locally |
| **VS Code extension** | Imports and dependents of the open file, the map, and rule warnings | No, runs locally |
| **Browser extension** | A map button and file dependencies right on github.com | No |

## 4. Why people will use it (and not something else)

| Alternative | What it does well | Why RepoMind is still worth it |
|---|---|---|
| **Asking Claude or ChatGPT** | Explains code when you ask | It tells; we show. Our map is exact and complete because every import is parsed, it is the same every time, it is instant for popular repos, and it appears without anyone asking (PRs, READMEs). Our MCP server gives those AIs the exact graph, so we make them better instead of competing with them. |
| **GitDiagram and other AI diagram tools** | A nice diagram from a URL | The AI guesses the architecture from file names and the README, so it is often wrong. The result is a static picture and every diagram costs API credits. Ours is computed from imports, clickable down to single files, and updates on push. |
| **madge, dependency-cruiser, Nx graph** | Accurate local graphs; dependency-cruiser has rules | Command-line first, configuration heavy, unreadable on big repos, no PR comments, no hosted links. We need no configuration, show folders first and details on demand, and live where reviews happen. |
| **Sourcegraph, CodeScene, Swimm** | Deep insight for large companies | Paid and heavy to set up. We are free, instant, and open source. |

**What makes RepoMind hard to copy**

1. **Accuracy is a measured promise.** We publish a benchmark comparing our import resolution with the TypeScript compiler on real repositories.
2. **Distribution is built into the product.** Every README embed, PR comment, and shared link brings new people.
3. **One open-source engine runs everywhere:** hosted, CLI, MCP, editor. Fixes reach every surface at once.

**Positioning statement:** For developers who need to understand or keep control of a codebase, RepoMind is the code map computed from real imports. It is instant on the web, automatic in every pull request, and available to your AI agent, unlike AI diagrams that guess or command-line tools that need setup.

## 5. Product principles

1. **Computed, not guessed.** No language model in the analysis path. Same input, same output.
2. **Value in five seconds.** A map is on screen before interest fades. Popular repos are precomputed; any other repo shows live progress.
3. **Folders first, details on demand.** Never dump 5,000 boxes on the screen.
4. **Show up where developers already are:** pull requests, READMEs, editors, AI agents.
5. **Read-only and safe.** We never run a repository's code, and we never write to it except our own PR comment and check.
6. **Free for public code, local for private code.** The CLI, MCP server, and editor extension never send code anywhere.
7. **Open-source core.** Anyone can check how the map is made.
8. **Small and sharp.** A feature that doesn't make the map more accurate or faster, and doesn't reach developers where they work, waits in the parking lot.

## 6. Who it's for

| Persona | Situation | What they do with RepoMind | Priority |
|---|---|---|---|
| **The explorer** | Wants to understand a popular open-source repo, or the codebase at a new job | URL swap, "start here", focus mode, search, tours | v1 (brings users in) |
| **The maintainer or reviewer** | Keeps a codebase healthy; reviews other people's PRs | PR maps, README embed, rules, compare | v1 (keeps users) |
| **The builder who codes with AI** | Ships fast with Cursor or Claude Code; has lost track of the structure | Map of their own repo, MCP server for their agent, PR summary of what the AI changed | v1.2 (daily use) |
| **The team** | Private repos, several people, shared rules | Private PR maps, org-wide rules, history | Later (paid) |

## 7. The core loop

```mermaid
flowchart LR
  A["Discover<br/>shared link, README embed,<br/>PR comment, search, post"] --> B["First map in under 5 s<br/>(the 'aha')"]
  B --> C["Explore<br/>expand, focus, search, path"]
  C --> D["Connect<br/>install the GitHub App,<br/>add an embed, add the MCP server"]
  D --> E["Habit<br/>a comment on every PR,<br/>the agent uses it daily"]
  E --> F["Share<br/>teammates see comments,<br/>visitors see embeds"]
  F --> A
```

- **Activated visitor:** interacts with the map (expand, focus, search, or path) in the first session.
- **Connected user:** has installed the GitHub App or has an embed that is being served. CLI and MCP use is not measured; see the analytics rules in 05 §18.

## 8. Feature catalog

| ID | Feature | Where it lives | Release |
|---|---|---|---|
| F1 | URL-swap map viewer | Web | Alpha |
| F2 | Map interactions: expand, focus, search, path, cycles, filters, source peek, share | Web, CLI, VS Code | Alpha |
| F3 | Repository summary and "start here" | Web | Alpha |
| F4 | Explore gallery of popular repos | Web | v1.0 |
| F5 | Accounts: GitHub sign-in, dashboard, settings | Web | v1.0 |
| F6 | README embeds and badges | Web, GitHub | v1.0 |
| F7 | PR maps: comment, check run, diff page | GitHub App, Web | v1.0 |
| F8 | Exports: JSON, SVG, PNG, Mermaid, DOT | Web (v1.0), CLI (v1.2) | v1.0 / v1.2 |
| F9 | Compare any two refs | Web | v1.1 |
| F10 | Architecture rules (`.repomind.yml`) | Engine, GitHub App, CLI, VS Code | v1.1 |
| F11 | CLI | Terminal, CI | v1.2 |
| F12 | MCP server for AI agents | Claude Code, Cursor, VS Code, other MCP clients | v1.2 |
| F13 | Browser extension | github.com | v1.3 |
| F14 | VS Code extension | Editor | v1.3 |
| F15 | Follow repos and weekly digest | Web, email | v1.4 |
| F16 | Tours: saved, shareable walkthroughs | Web | v1.4 |
| F17 | More languages (Python first) | Engine | v1.5 |
| F18 | Paid plans: private repos at scale, teams | Web | Later, gated (S17) |

### F1 · URL-swap map viewer

Change `github.com` to `repomind.dev` in any public repository URL. The home page also accepts a pasted URL or `owner/repo`.

| URL | Opens |
|---|---|
| `repomind.dev/{owner}/{repo}` | Map of the default branch |
| `repomind.dev/{owner}/{repo}/tree/{ref}` | Map at that branch, tag, or commit |
| `repomind.dev/{owner}/{repo}/tree/{ref}/{folder}` | Same, with that folder expanded |
| `repomind.dev/{owner}/{repo}/blob/{ref}/{file}` | Same, focused on that file |
| `repomind.dev/{owner}/{repo}/commit/{sha}` | Map at that commit |
| `repomind.dev/{owner}/{repo}/compare/{base}...{head}` | Comparison (F9) |
| `repomind.dev/{owner}/{repo}/pull/{number}` | PR diff view (F7) |

| Situation | What the user sees |
|---|---|
| A snapshot exists for the latest commit | The map, instantly |
| A snapshot exists for an older commit | The older map at once, with a banner: "Showing the map from 2 days ago (`a1b2c3d`). Updating to the latest commit…" The page updates itself when the new snapshot is ready. |
| No snapshot yet | A progress screen with live steps (downloading, reading files, resolving imports, building the map) and counts. Leaving the page does not cancel the work. |
| Repository not found | "We couldn't find `owner/repo` on GitHub." Check the spelling or open it on GitHub. |
| Private repository | "This repository is private." Install the GitHub App to map it, or use the CLI locally. |
| Too large for hosted analysis | "This repository is too big to map online (limit: 20,000 source files)." Offer `npx repomind` as a copyable command. |
| No supported language | "RepoMind maps JavaScript and TypeScript today." A **Tell me when Python is supported** button records demand (05 §18). |
| Empty repository | "This repository has no files yet." |
| Analysis failed | What happened in one sentence, a **Try again** button, and the error code in small text |
| Rate limited | "You've started a lot of new maps. Try again in N minutes, or sign in for a higher limit." |

Bots and crawlers never start an analysis. They get the page with a `noindex` tag until a snapshot exists.

**Targets:** time to map p75 ≤ 2.5 s for cached repos; ≤ 30 s from request to map for a fresh repo with up to 2,000 source files.

### F2 · Map interactions

- **Folders first.** The map opens with folders collapsed so that about 40–60 boxes are visible. Arrows between folders show how many imports cross them; thicker means more.
- **Expand and collapse** a folder by clicking it. Breadcrumbs show where you are.
- **Focus a file** by double-clicking it, or open it via `/blob/` URLs. The map shows the file, what it imports, and what imports it; everything else fades. Depth can be 1, 2, or 3 steps.
- **Details panel:** path, kind, lines of code, imports (internal and packages), imported by, cycle membership, entry-point reasons, **Open on GitHub** at the exact commit, and **Copy path**.
- **Source peek:** view the file's code in the panel. For public repos it is fetched by the browser straight from GitHub; RepoMind never stores source code.
- **Search (⌘K / Ctrl+K):** fuzzy search over file paths, plus commands (toggle filters, find a path, show cycles, switch theme).
- **Path finder:** pick two files and see the shortest import chain between them.
- **Cycles view:** every circular import group, worst first; click to highlight.
- **Hotspots and entry points:** most depended-on files and detected entry points.
- **Filters:** hide tests, stories, config files, type-only imports, external packages.
- **Outline view:** an accessible tree of folders and files with dependency lists, for keyboards, screen readers, and phones.
- **Share:** every view state (focus, expanded folders, filters, path) lives in the URL. **Copy link** can pin the exact commit ("permalink").
- **Report a wrong edge:** opens a pre-filled GitHub issue (repo, commit, file, import). This keeps accuracy honest.

### F3 · Repository summary and "start here"

A strip above the map shows files, internal imports, external packages, cycles, and entry points. A **Start here** card lists the entry points and top hotspots, computed rather than written by AI. The same facts are rendered as plain HTML so search engines and people without JavaScript see them.

### F4 · Explore gallery

`/explore` shows popular repositories with ready-made maps and thumbnails, filterable by framework (Next.js, Vite, Node, libraries, monorepos). It is the first place new visitors browse, and its pages are the main search-engine entry.

### F5 · Accounts

GitHub sign-in only. Viewing public maps never needs an account. An account is needed to install and manage the GitHub App, change per-repo settings, follow repos (F15), and save tours (F16). The dashboard lists connected repositories, followed repositories, and tours. Settings covers notifications, sign out, and **delete account** (removes your data within 30 days; see 07 §6).

### F6 · README embeds and badges

- `repomind.dev/{owner}/{repo}/embed.svg` is a folder-level diagram for READMEs. Options: theme (light, dark, auto), depth, focus folder, hide tests, width.
- `repomind.dev/{owner}/{repo}/badge.svg?metric=files|cycles|packages|map` is a small shields-style badge.
- The embed builder at `/{owner}/{repo}/embed` has a live preview and copyable Markdown or HTML, including a `<picture>` snippet for GitHub light and dark mode.
- **Freshness:** embeds serve the latest map immediately. At most once every 10 minutes per repo, a request checks whether the default branch moved and refreshes in the background. With the GitHub App installed, every push to the default branch refreshes it.
- A small "repomind.dev" footer on every embed is part of the growth loop.

### F7 · PR maps (GitHub App)

When a PR is opened or updated in a repo with the app installed:

1. **One sticky comment**, edited on every push, with:
   - a one-line summary: areas touched, new or removed internal dependencies, new packages, new or fixed cycles;
   - **impact**: how many files and entry points depend on the changed files;
   - a small Mermaid diagram of the touched areas (GitHub renders Mermaid natively);
   - new rule violations, once rules exist (F10);
   - a link to the interactive diff page.
2. **A check run** named "RepoMind" that summarizes the same facts. It only fails when the repo's rules file marks a new violation as `error`.
3. **The diff page** `/{owner}/{repo}/pull/{number}` shows the map in diff mode: added in green, removed faded, changed files in amber.

| Setting (per repository) | Values | Default |
|---|---|---|
| PR comments | Off / only when structure changes / always | Only when structure changes |
| Check runs | On / off | On |
| Draft PRs | Skip until ready / include | Skip until ready |

If someone deletes our comment, we do not post it again on that PR. Private repos are supported because the app grants access; their maps are only visible to people with access to the repo.

### F8 · Exports

Web: download the current view as SVG, PNG, or Mermaid, or the whole graph as JSON. CLI: JSON, Mermaid, SVG, PNG, and Graphviz DOT for any folder or depth. The JSON format is documented and versioned (05 §2), so other tools can build on it.

### F9 · Compare

`/{owner}/{repo}/compare/{base}...{head}` mirrors GitHub's compare URL: what changed in the structure between two refs, with the same diff view as PR maps. Typical use: "what changed in the architecture between v1 and v2?"

### F10 · Architecture rules

A `.repomind.yml` file in the repo declares rules: forbidden dependencies ("components must not import db"), allowed-only dependencies, isolated feature folders, ordered layers, no cycles, maximum dependents. Rules are checked in PR maps (only **new** violations are reported), in the CLI for CI, and in VS Code. In the viewer, select a folder and choose **Forbid dependencies from here to…** to generate the YAML. The same file can hold analysis hints such as bundler aliases. Full spec: 05 §12.

### F11 · CLI

`npx repomind` analyzes the current folder and opens the map in your browser from a local server. Nothing leaves your machine. `repomind check` runs the rules in CI with GitHub annotations and proper exit codes. `repomind export` writes diagrams, and `repomind diff` compares two git refs. Spec: 05 §13.

### F12 · MCP server

`@repomind/mcp` runs locally and gives AI coding agents tools such as `repomind_dependents`, `repomind_impact`, `repomind_path`, and `repomind_check`. Before editing a file, the agent can see exactly what depends on it. One-line setup for Claude Code, Cursor, and VS Code. Spec: 05 §14.

### F13 · Browser extension

On github.com it adds a **Map** button on repository pages, a small "imports / imported by" panel on file pages (loaded on click by default), and a structure summary on PR pages. It never sends anything for private repositories. Spec: 05 §15.

### F14 · VS Code extension

It adds an **Imports / Imported by** view for the open file, an **Open map** command in a webview, **Reveal in map**, a status bar item for cycles, and rule violations in the Problems panel. Everything runs locally. Spec: 05 §16.

### F15 · Follow and weekly digest

Follow a repository from its map. Once a week, signed-in followers get an email if anything notable changed in its structure: new cycles, new top-level folders, packages added or removed, files that gained many dependents. Each item links to the compare view. No change, no email. One-click unsubscribe.

### F16 · Tours

A tour is a saved walkthrough: an ordered list of steps, each a highlighted file or path with a short note ("1. Requests enter here → 2. Auth is checked here → …"). Tours are shared at `/{owner}/{repo}/tours/{slug}` and are great for onboarding docs and blog posts. They can be pinned to a commit.

### F17 · More languages

Python is next (imports, relative imports, src layouts, namespace packages, Django and FastAPI entry points). After that, Go, then whichever language gets the most **Tell me when supported** clicks. Each language must pass the same kind of accuracy benchmark before release.

### F18 · Paid plans (later)

See §12. Nothing is built until the gate in S17 is met.

## 9. Release plan

| Release | Stages | What users get | Gate to ship |
|---|---|---|---|
| **Alpha (M2)** | S00–S06 | URL-swap map with all F2 interactions, for invited testers | 20+ testers have used it; top 10 issues fixed |
| **v1.0 public launch (M3)** | S07–S11 | Accounts, explore, embeds and badges, GitHub App with PR maps, web exports, open-source repo | Launch checklist in S11 complete |
| **v1.1** | S12 | Rules and compare | Rules work end to end in PR maps |
| **v1.2 (M4)** | S13 | CLI and MCP server | Published to npm; documented MCP setup tested in two clients |
| **v1.3 (M5)** | S14 | Browser and VS Code extensions | Listed in the stores |
| **v1.4** | S15 | Follow, digest, tours | Digest sends reliably; unsubscribe works |
| **v1.5 (M6)** | S16 | Python | Benchmark passes |
| **Paid (M7)** | S17 | Plans for private repos and teams | Gate met (S17) |

Do not do a big public launch before PR maps exist: launch traffic only comes once, and PR maps are what bring people back. Small posts during the alpha are fine.

## 10. What we will not build (non-goals)

| Not building | Why |
|---|---|
| AI chat or AI explanations in the core product | It breaks "computed, not guessed", costs money per use, and every AI tool already does it. An opt-in version using the user's own key is in the parking lot. |
| A code search engine | GitHub already has a good one. |
| Hosting or storing source code | Privacy, cost, and licensing. We store the graph only. |
| Runtime tracing or profiling | A different product. |
| Security vulnerability scanning | We show structure; we are not a security scanner. |
| A graph of functions and classes (symbol level) in v1 | Files first. It is in the parking lot. |
| GitLab and Bitbucket in v1 | Focus. Parking lot. |
| Billing before the gate | Growth first (S17). |
| "Architecture health scores" with made-up numbers | Only facts we can compute and explain. |

## 11. Success metrics

**North star: weekly active connected repositories.** These are distinct repositories where RepoMind did useful work in the last 7 days: a PR comment posted, an embed served to readers, or a rule check run through the app. It grows only if the retention loop works.

| Area | Metric | Definition | Target, 90 days after launch |
|---|---|---|---|
| Reach | Monthly map viewers | Unique visitors who saw a map | 20,000 |
| Reach | Referral share | Share of map views that came from embeds, PR comments, or shared links | ≥ 30% |
| Activation | Activated visitors | First-time visitors who interact with the map | ≥ 40% |
| Activation | Time to map | p75 from page open to map on screen (cached repo) | ≤ 2.5 s |
| Conversion | App installs | GitHub App installations | 500 |
| Retention | W2 retention | Signed-in users active again in their second week | ≥ 25% |
| Retention | Active connected repos | North star | 150 |
| Community | GitHub stars | On the open-source repo | 1,000 |
| Quality | Analysis success rate | Snapshots ready ÷ snapshots attempted, excluding "too large" and "unsupported" | ≥ 97% |
| Quality | Resolution accuracy | Agreement with the TypeScript compiler on the benchmark (05 §3.6) | ≥ 99% |
| Quality | Fresh analysis time | p90 for repos with up to 2,000 source files | ≤ 45 s |

These targets help us prioritize; they are not predictions. Guardrails: PR comment opt-out rate (if more than 10% of repos turn comments off, they are too noisy), error rate, and monthly infrastructure cost (08 §10).

## 12. Free and paid

**Always free:**
- maps of public repositories on the web;
- embeds and badges;
- PR maps on public repositories;
- the CLI, MCP server, and browser and VS Code extensions;
- the open-source engine.

**Free during the launch period:** PR maps on private repositories, with fair-use limits (05 §9.6).

**May become paid later (decided in S17, never before the gate):**
- private repositories beyond a free allowance;
- team workspaces;
- longer history;
- organization-wide rules;
- priority analysis.

**Promise:** anything that is free and local today stays free and local.

## 13. Supported languages and frameworks

**v1: JavaScript and TypeScript.** File types: `.js .jsx .mjs .cjs .ts .tsx .mts .cts .d.ts`, plus imported `.json`, `.css`, and asset files as leaf nodes.

**What the engine understands:**
- relative imports;
- `tsconfig`/`jsconfig` `paths` and `baseUrl`, including `extends`;
- TypeScript's `.js`-means-`.ts` convention;
- npm, yarn, and pnpm workspaces, mapping package names to source folders even when `main` points to a missing `dist/`;
- package `exports`;
- `require`;
- dynamic `import()` with a literal path;
- type-only imports;
- re-exports;
- Node built-ins.

**Entry-point conventions:**

| Framework or project type | What counts as an entry point |
|---|---|
| Next.js | App and Pages router pages, layouts, routes, middleware/proxy |
| Vite | `index.html` scripts |
| React Router / Remix | Route modules and root |
| Astro | Pages (`.astro` component scripts come later) |
| Expo Router | Route files |
| Node CLIs and servers | `bin` and `main` |
| Libraries | `exports` and `main` |

**Not yet supported:**

| Case | What happens today |
|---|---|
| `<script>` blocks in `.vue`, `.svelte`, `.astro` files | Planned for S16 |
| Bundler-only aliases that aren't in tsconfig | Declare them in `.repomind.yml` under `analysis.aliases` |
| Computed imports such as ``import(`./locales/${lang}.json`)`` | Shown as a diagnostic, not an edge |
| `require.context`, `import.meta.glob` | Shown as a diagnostic, not an edge |

**Next:** Python (S16), then Go, then by demand.

Hosted limits (archive size, file counts, time) are in 05 §9.6. Past the limits, the CLI has no limits except your machine.

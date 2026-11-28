# S06 · Map viewer (URL swap)

> **Goal:** `repomind.dev/{owner}/{repo}` shows a fast, accurate, interactive map with every F2 interaction, and 20+ invited testers have used it.
> **Estimate:** 3 weeks · **Depends on:** S03, S05 · **Milestone:** M2 (private alpha) · **Status:** not started

## Why this stage matters

This is the "aha" moment (01 §7). If the first map isn't on screen within seconds and isn't obviously useful, nothing else we build will get a chance.

## Exit criteria

- [ ] Featured repos: time to map p75 ≤ 2.5 s (measured with `map_viewed.ms_to_map`)
- [ ] A fresh repo with up to 2,000 source files: map on screen ≤ 30 s after the request, with live progress
- [ ] All F2 interactions work by mouse and by keyboard (expand, focus, details, peek, search, path, cycles, hotspots, filters, outline, share)
- [ ] Every F1 error state (01 §8) has a designed screen with the right action
- [ ] The Playwright E2E suite (RM-0617) passes in CI; axe shows no serious violations
- [ ] The private alpha (RM-0618) is done: 20+ testers, and the top 10 issues are fixed or ticketed

## Out of scope

- Accounts (S07), the marketing site (S08), embeds (S09), PR diff mode (S10), compare (S12), tours (S15)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0601 | Design tokens and UI primitives (`@repomind/ui`) | feature | L | RM-0105 | todo |
| RM-0602 | Routes, reserved paths, and a temporary home page | feature | M | RM-0007, RM-0601 | todo |
| RM-0603 | Public API v1: repo status, ensure snapshot, job progress | feature | M | RM-0502, RM-0404 | todo |
| RM-0604 | Map page server shell, stats, and SEO text | feature | M | RM-0602, RM-0603 | todo |
| RM-0605 | Analyzing and error states | feature | M | RM-0604 | todo |
| RM-0606 | Viewer core: data loading, layout worker, canvas | feature | L | RM-0302, RM-0601 | todo |
| RM-0607 | Expand, collapse, and focus mode | feature | M | RM-0606 | todo |
| RM-0608 | Details panel and source peek | feature | M | RM-0606 | todo |
| RM-0609 | Search and command palette | feature | M | RM-0606 | todo |
| RM-0610 | Path finder, cycles, hotspots, and entry points | feature | M | RM-0607 | todo |
| RM-0611 | Filters | feature | S | RM-0607 | todo |
| RM-0612 | URL state, permalinks, and sharing | feature | M | RM-0607 | todo |
| RM-0613 | Outline view and phone layout | feature | M | RM-0607 | todo |
| RM-0614 | Analytics foundation and map events | feature | S | RM-0604 | todo |
| RM-0615 | Performance pass | chore | M | RM-0610 | todo |
| RM-0616 | Report a wrong edge | feature | S | RM-0608 | todo |
| RM-0617 | End-to-end tests | chore | M | RM-0612 | todo |
| RM-0618 | Private alpha | chore | M | RM-0617 | todo |

**Parallel work:** RM-0606–RM-0613 can start once S03 is done, using `graph.json` files from `pnpm analyze` (RM-0213). They don't need the worker.

---

### RM-0601 · Design tokens and UI primitives (`@repomind/ui`)
**Why:** every screen from here on uses these. Build them once, correctly.
**Do:**
- [ ] `tokens.css` exactly as in 02 §15 (light, dark, and system), the group palette, and motion tokens. Map them in Tailwind v4 `@theme`.
- [ ] Fonts with `next/font`: Inter, Source Serif 4, and Geist Mono, exposed as CSS variables.
- [ ] A theme toggle (System, Light, Dark) with no flash on load, stored in a cookie for the server render.
- [ ] Primitives from 02 §8: Button, Input (with the repo URL variant), Tabs, Tooltip, Popover, Dropdown menu, Dialog, Toast, Badge, Card, Panel/Sheet, Kbd, Path, Stat, Progress steps, Empty state, Error state, Skeleton, Banner. Each has all states and keyboard behavior.
- [ ] A simple `/-/ui` page (dev and preview only) showing every primitive in both themes.
**Done when:**
- [ ] The showcase page passes axe in both themes
- [ ] Keyboard behavior works for Dialog, Menu, Tabs, and Command list
**Refs:** 02 §3–§8 · 02 §15

### RM-0602 · Routes, reserved paths, and a temporary home page
**Why:** the URL swap must work for every GitHub URL shape and never collide with our pages.
**Do:**
- [ ] Next.js routes from 05 §10.1 for the map:
  - `[owner]/[repo]`;
  - `tree/[...refAndPath]`, `blob/[...refAndPath]`, `commit/[sha]`.
- [ ] Validate `owner` and `repo` (05 §9.1); invalid names give a 404.
- [ ] Redirect one-segment `/{owner}` to GitHub (05 §10.2).
- [ ] Canonical-casing 308 redirects (05 §10.5).
- [ ] A temporary home page: logo, one-sentence pitch, the repo URL input, and five example repos. It is replaced in S08.
**Done when:**
- [ ] Route tests for each URL shape, including refs with slashes and file paths with spaces or unicode
**Refs:** 05 §10 · ADR-015

### RM-0603 · Public API v1: repo status, ensure snapshot, job progress
**Why:** the page, the viewer, and later the extension all use these endpoints.
**Do:**
- [ ] `GET /api/v1/repos/{owner}/{repo}`, `POST …/snapshots`, `GET /api/v1/jobs/{id}`, `GET /api/v1/snapshots/{id}`, `GET /api/v1/snapshots/{id}/graph`, using the shapes in 05 §9.3.
- [ ] Shared route helpers for the envelope and error codes (05 §9.4).
- [ ] Upstash rate limits from 05 §9.5 with headers. Bots never trigger analyses. Respect `ANALYSIS_ENABLED`.
- [ ] `ensureSnapshot(owner, repo, ref)` in the web tier:
  1. resolve the ref (RM-0502);
  2. sync metadata if missing (RM-0503, inline with a timeout);
  3. call `ensureSnapshotRow` (RM-0404).
**Done when:**
- [ ] API tests for every success path, every error code, rate limiting, and bot behavior
- [ ] No endpoint fetches a URL built from unchecked input (07 T6)
**Refs:** 05 §9 · 04 §3.2 · 07 T6 · 07 T15

### RM-0604 · Map page server shell, stats, and SEO text
**Why:** the page must render instantly with real facts, even before the graph loads.
**Do:**
- [ ] A Server Component that:
  - resolves the snapshot, using `use cache` with `cacheTag('repo:{id}')` (check the Next.js 16 docs);
  - renders the top bar (repo, ref selector, short SHA), the summary strip, and the "Start here" card from `snapshot.stats`;
  - passes the graph URL to the client viewer.
- [ ] Server-rendered text: counts, top folders, hotspots, entry points, and cycles, for crawlers and people without JavaScript.
- [ ] `generateMetadata` for the title and description. `noindex` while no snapshot is ready.
- [ ] Stale-while-revalidate: show `latestReady` plus the "updating" banner, and poll until the new snapshot is ready.
**Done when:**
- [ ] HTML for a featured repo contains the stats with JavaScript disabled
- [ ] The banner flow works in a test with a mocked API
**Refs:** 04 §3.2 · 04 §5 · 01 §8 F1 · F3

### RM-0605 · Analyzing and error states
**Why:** waiting and failure must feel cared for, not broken.
**Do:**
- [ ] A progress card per 02 §10.4: steps with live counts, elapsed time, queue position, "you can leave this page", and three featured maps while waiting. It polls `/api/v1/jobs/{id}` every second (TanStack Query) and stops after success, failure, or 5 minutes.
- [ ] Designed screens for every F1 error: not found, private, too large (with a copyable `npx repomind`), unsupported (the "Tell me when…" button, which fires `language_requested`), empty, failed (retry), rate limited (with the time left).
**Done when:**
- [ ] Each state is covered by a component test and reviewed in both themes and at phone width
**Refs:** 01 §8 F1 · 02 §10.4 · 05 §9.4

### RM-0606 · Viewer core: data loading, layout worker, canvas
**Why:** the interactive map itself.
**Do:**
- [ ] `@repomind/viewer`:
  - a zustand store;
  - graph loading (fetch from the CDN, parse in a Web Worker for large files);
  - `createIndex`;
  - aggregation (`@repomind/layout`);
  - ELK in a Web Worker;
  - React Flow with custom node and edge components following 02 §9.
- [ ] Zoom, pan, fit, minimap, legend, controls, and the direction toggle. Label hiding by zoom level (02 §9.4).
- [ ] A host adapter interface (`openFile`, `getSourceUrl`, `analytics`) so the CLI and VS Code can reuse the viewer.
- [ ] Lazy-load the viewer bundle after the page shell.
**Done when:**
- [ ] The map renders for all benchmark graphs
- [ ] 300 visible nodes pan and zoom smoothly (≥ 50 fps on a mid-range laptop)
- [ ] No console errors
**Refs:** 04 §3.5 · 02 §9 · ADR-009

### RM-0607 · Expand, collapse, and focus mode
**Why:** folders first, details on demand.
**Do:**
- [ ] Click a folder to expand or collapse it, with an animated layout transition (≤ 300 nodes; otherwise it jumps).
- [ ] Breadcrumbs for the expanded path.
- [ ] Double-click a file, or arrive via a `/blob/` URL, for focus mode with depth 1–3 and fading of unrelated nodes. Selection highlighting with dep-out and dep-in colors (02 §9.3).
- [ ] "Collapsed N big folders" notices from the 600-node cap.
**Done when:**
- [ ] Component tests for state transitions
- [ ] Keyboard: Space toggles a folder, Enter focuses, Escape exits focus
**Refs:** 02 §9 · 05 §4.1

### RM-0608 · Details panel and source peek
**Why:** answers "what is this file and what touches it?"
**Do:**
- [ ] The panel content from F2:
  - path (copyable), kind, LOC;
  - imports (files and packages) and imported-by, each clickable to select;
  - cycle membership and entry-point reasons;
  - **Open on GitHub** at the exact SHA.
- [ ] Source peek: fetch `raw.githubusercontent.com/{o}/{r}/{sha}/{path}` from the browser (public repos only). Add a lightweight highlighter that outputs escaped text, cap at 200 KB, and add CSP `connect-src` for that origin.
**Done when:**
- [ ] A file named `<img src=x onerror=alert(1)>.ts` renders as text everywhere (07 T7)
- [ ] Source peek works and fails gracefully (offline, too large, 404)
**Refs:** 01 §8 F2 · ADR-013 · 07 T7

### RM-0609 · Search and command palette
**Why:** the fastest way to any file.
**Do:**
- [ ] ⌘K / Ctrl+K palette: fuzzy path search (subsequence scoring with path-segment bonuses, top 50 results) and commands (toggle each filter, find path, show cycles, show hotspots, switch view, switch theme, copy link).
- [ ] Selecting a file expands to it and selects it.
**Done when:**
- [ ] Searching 20,000 paths returns results in under 30 ms per keystroke
- [ ] Fully keyboard-operable; screen readers announce the result count
**Refs:** 02 §8 · 01 §8 F2

### RM-0610 · Path finder, cycles, hotspots, and entry points
**Why:** the questions people actually come with.
**Do:**
- [ ] Path finder: choose "from" and "to" (search or right-click), compute `shortestPath`, and highlight it with step numbers. Show "no path" clearly.
- [ ] Cycles view: a list sorted by size with a highlight. Hotspots and entry-points lists, each item focusing the map.
**Done when:**
- [ ] Each view works on benchmark repos with known cycles
- [ ] Each view is reachable from the view tabs and from the command palette
**Refs:** 05 §3.8–3.9 · 02 §9.3

### RM-0611 · Filters
**Why:** hide noise (tests, configs, types) by default and on demand.
**Do:**
- [ ] Filter menu: tests, stories, config, type-only imports, packages. Defaults from 05 §10.4. Filters re-run aggregation.
**Done when:**
- [ ] Toggling any filter updates the map within 500 ms on a 5,000-file repo
- [ ] State is reflected in the URL
**Refs:** 05 §10.4

### RM-0612 · URL state, permalinks, and sharing
**Why:** a shared link must show exactly what the sender saw.
**Do:**
- [ ] Two-way sync between store and URL for the params in 05 §10.4, using `replaceState` while browsing and `pushState` for focus changes. Drop unknown paths with a toast.
- [ ] Share menu:
  - **Copy link** (current ref) and **Copy permalink** (pinned SHA);
  - links get `?ref=share` for attribution;
  - download SVG, PNG (rendered client-side with the same renderer), Mermaid, and JSON (F8 web exports).
**Done when:**
- [ ] Round-trip test: set a state → copy the link → open it in a new context → identical view
- [ ] Back and forward restore focus
**Refs:** 05 §10.4 · 01 §8 F2, F8

### RM-0613 · Outline view and phone layout
**Why:** accessibility, and phones, where a canvas is awkward.
**Do:**
- [ ] Outline view: an accessible tree (`role="tree"`, `aria-level`) of folders and files with counts. Each file expands to show its imports and imported-by. It shares the selection with the map.
- [ ] Phone layout below `md`: outline by default, a map tab, and the details panel as a bottom sheet (02 §10.3).
**Done when:**
- [ ] Screen-reader walkthrough with VoiceOver or NVDA done and notes written in the PR
- [ ] axe is clean
- [ ] Usable at 360 px wide
**Refs:** 02 §10.3 · 02 §14

### RM-0614 · Analytics foundation and map events
**Why:** measure time to map, interactions, and sources from day one.
**Do:**
- [ ] PostHog setup in cookieless mode for anonymous visitors (answers 10 §2 Q7). A thin `track()` wrapper that refuses private repo names and paths.
- [ ] Events: `map_viewed`, `map_action`, `share_link_copied`, `export_downloaded`, `language_requested`, plus the server-side `analysis_requested` and `analysis_finished` (05 §18). Source detection from the `?ref=` param and the referrer.
**Done when:**
- [ ] Events show up in the PostHog dev project with the right properties
- [ ] A unit test proves private repo data is never sent
**Refs:** 05 §18 · ADR-014

### RM-0615 · Performance pass
**Why:** hit the budgets before the alpha.
**Do:**
- [ ] Add `pnpm --filter web analyze` (bundle analyzer). Measure the map route bundle, time to map, and interaction latency. Code-split the viewer. Virtualize long lists. Memoize node renderers. Cache layouts per visible set.
- [ ] Lighthouse and Web Vitals on three representative repos.
**Done when:**
- [ ] The budgets in 06 §10 (time to map, interaction, layout, JavaScript size) are met, with numbers in the PR
**Refs:** 06 §10

### RM-0616 · Report a wrong edge
**Why:** a cheap, honest accuracy loop.
**Do:**
- [ ] In the details panel and the edge tooltip: **Report a problem** opens a pre-filled GitHub issue using the "wrong edge" form (repo, SHA, file, specifier, what's wrong). Fire `wrong_edge_reported`.
**Done when:**
- [ ] The generated issue URL fills in every field
**Refs:** 01 §8 F2 · 08 §11

### RM-0617 · End-to-end tests
**Why:** keep the core experience from breaking.
**Do:**
- [ ] Playwright with a mocked API and fixture graphs:
  - featured map loads;
  - expand a folder;
  - search and select;
  - focus mode;
  - path finder;
  - share-link round trip;
  - the analyzing flow until ready;
  - each error state;
  - the phone layout.
- [ ] axe on the map page, the analyzing state, and an error state.
**Done when:**
- [ ] The suite runs in CI in under 5 minutes and passes
**Refs:** 06 §9

### RM-0618 · Private alpha
**Why:** real people find real problems before the public does.
**Do:**
- [ ] Deploy to production behind an "alpha" label. Invite 20–50 developers (09 §3). Give them a short feedback form (biggest confusion, a repo that looked wrong, would they use it weekly?).
- [ ] Triage every report: fix or ticket it. Fix the top 10 before closing the stage.
- [ ] Write the alpha summary (numbers plus the top lessons) at the bottom of this file.
**Done when:**
- [ ] 20+ testers have each viewed at least 3 maps
- [ ] The top 10 issues are fixed or ticketed
- [ ] The summary is written
**Refs:** 09 §3 · 01 §9

---

## Alpha summary (fill in at RM-0618)

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

# S14 · Browser and VS Code extensions

> **Goal:** RepoMind appears inside github.com (Map button, file dependencies, PR summary) and inside VS Code (dependencies view, map, rule warnings).
> **Estimate:** 3 weeks · **Depends on:** S13 · **Milestone:** M5 · **Status:** not started

## Why this stage matters

Developers spend their day on GitHub and in their editor. Meeting them there means RepoMind gets used without anyone deciding to visit our site.

## Exit criteria

- [ ] The browser extension is published on the Chrome Web Store, Firefox AMO, and Edge Add-ons, with minimal permissions and no activity on private repos
- [ ] The VS Code extension is published on the VS Code Marketplace and Open VSX; the dependencies view updates within 1 s of a save
- [ ] Both have store listings with screenshots and a privacy section matching 07 §5
- [ ] The file-neighbors API responds in under 150 ms (cached) for featured repos

## Out of scope

- A JetBrains plugin (parking lot)
- Auth inside the browser extension (not needed for public repos)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1401 | Browser extension foundation | chore | M | RM-0104 | todo |
| RM-1402 | File-neighbors API | feature | S | RM-0603 | todo |
| RM-1403 | Repo and file page integration | feature | L | RM-1401, RM-1402 | todo |
| RM-1404 | PR page summary card | feature | M | RM-1403, RM-1204 | todo |
| RM-1405 | Browser store listings and publishing | chore | M | RM-1404 | todo |
| RM-1406 | VS Code extension foundation and dependencies view | feature | L | RM-1304 | todo |
| RM-1407 | VS Code map webview | feature | M | RM-1406, RM-1303 | todo |
| RM-1408 | VS Code rule diagnostics and status bar | feature | M | RM-1406, RM-1202 | todo |
| RM-1409 | VS Code publishing | chore | S | RM-1407, RM-1408 | todo |

RM-1401–RM-1405 (browser) and RM-1406–RM-1409 (VS Code) are independent tracks.

---

### RM-1401 · Browser extension foundation
**Why:** a clean MV3 base without the old product's features.
**Do:**
- [ ] Strip the legacy extension (auth, chat, compare, panel UI). Keep the Vite + crxjs build.
- [ ] Manifest per 05 §15: minimal permissions, a background service worker as the API client, content-script scaffolding, and an options page (settings in `chrome.storage.sync`).
- [ ] Page-type detection from the URL plus DOM checks, SPA navigation handling, and private-repo detection that does nothing on private repos.
**Done when:**
- [ ] Tests for page-type detection from recorded GitHub HTML snapshots, including the private label
**Refs:** 05 §15 · 07 T21

### RM-1402 · File-neighbors API
**Why:** a small, fast answer for one file, so the extension never downloads whole graphs.
**Do:**
- [ ] `GET /api/v1/repos/{o}/{r}/files?ref=&path=` per 05 §9.3: read the artifact server-side (LRU), use `neighbors()`, cap lists at 100, and cache headers per 05 §20.
**Done when:**
- [ ] API tests for missing path, unknown repo, and private repo; latency under 150 ms when cached
**Refs:** 05 §9.2–9.3 · 05 §20

### RM-1403 · Repo and file page integration
**Why:** the Map button and file panel are the extension's main value.
**Do:**
- [ ] **Map** button next to the repository's Code button (with a floating fallback), linking to the map at the current ref and path.
- [ ] Blob pages: a collapsible "Imported by N · Imports M" panel, loaded on click by default (auto-load option), with lists linking to GitHub file pages and to the map focus.
- [ ] Follow GitHub's light and dark theme. Remove injected nodes cleanly on navigation.
**Done when:**
- [ ] Works on 10 sample repos and survives navigating between pages without duplicate buttons; manual test notes are in the PR
**Refs:** 05 §15

### RM-1404 · PR page summary card
**Why:** structure changes right where the review happens, even without the app installed.
**Do:**
- [ ] On `/pull/{n}` pages of public repos: read the base and head refs from the page, call the compare API, and show a compact card (areas touched, new dependencies, cycles, impact) with a link to the diff page. If the RepoMind app's comment already exists on the PR, show a smaller "See RepoMind comment" link instead.
**Done when:**
- [ ] Works on sample PRs, including one with a new cycle; it handles "analyzing" with a short poll
**Refs:** 05 §9.2 · 01 §8 F13

### RM-1405 · Browser store listings and publishing
**Why:** distribution.
**Do:**
- [ ] Store listings:
  - name and short description;
  - 5 screenshots and a promo tile;
  - privacy disclosures (no data collection; repo, ref, and path are sent to the RepoMind API only for public repos, only when used).
- [ ] A CI job that builds the store zips on an `extension-v*` tag. Handle Firefox's MV3 host-permission prompt in the options page.
**Done when:**
- [ ] Live in the Chrome, Firefox, and Edge stores, with install links on the website
**Refs:** 08 §3 · 07 §5

### RM-1406 · VS Code extension foundation and dependencies view
**Why:** the editor is where the questions come up.
**Do:**
- [ ] Create `apps/vscode`: activation events (05 §16), the engine in a `worker_threads` worker via `createLiveGraph`, and a file-system watcher.
- [ ] **RepoMind: Dependencies** tree view for the active editor (Imports, Imported by, Cycles). Clicking an item opens the file.
- [ ] Commands: Refresh, Show Impact of Current File (a quick pick listing dependents).
**Done when:**
- [ ] Integration tests with `@vscode/test-electron` on a fixture workspace; the view updates within 1 s of a save
**Refs:** 05 §16 · 04 §3.11

### RM-1407 · VS Code map webview
**Why:** the full map, next to the code.
**Do:**
- [ ] **RepoMind: Open Map** loads the standalone viewer bundle (RM-1303) in a webview with a strict CSP. Messages: `openFile`, `reveal`. **Reveal Current File in Map** focuses the active file.
**Done when:**
- [ ] Works on the fixture workspace; follows the editor theme (light or dark)
**Refs:** 05 §16

### RM-1408 · VS Code rule diagnostics and status bar
**Why:** rule violations appear while typing, not in CI an hour later.
**Do:**
- [ ] Evaluate `.repomind.yml` on each graph update. Show violations as diagnostics on the import line (using `importSites`), with source `RepoMind`.
- [ ] A status bar item for cycles (hidden at 0) that opens the cycles view.
- [ ] Settings from 05 §16.
**Done when:**
- [ ] A fixture with violations shows them on the right lines; fixing an import clears its diagnostic within 1 s
**Refs:** 05 §16 · 05 §12

### RM-1409 · VS Code publishing
**Why:** distribution, in both marketplaces.
**Do:**
- [ ] Marketplace listing (icon, README with GIFs, privacy note: everything runs locally). A CI job on a `vscode-v*` tag with approval runs `vsce publish` and `ovsx publish`.
**Done when:**
- [ ] Live on the VS Code Marketplace and Open VSX, with install links on the website
**Refs:** 08 §3

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

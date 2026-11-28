# S09 · Embeds and badges

> **Goal:** a README diagram and badges that are fast, safe, good-looking in GitHub light and dark mode, and that update themselves.
> **Estimate:** 1 week · **Depends on:** S03, S05 (can run alongside S08) · **Milestone:** — · **Status:** not started

## Why this stage matters

Every embed is a small, permanent billboard on someone else's README (09 §2). It is also the first reason a maintainer has to keep RepoMind around.

## Exit criteria

- [ ] `embed.svg` for a ready repo responds in ≤ 100 ms when cached (≤ 300 ms uncached), and looks right on GitHub in both themes using the `<picture>` snippet
- [ ] After a push to the default branch, the embed shows the new map within 15 minutes, even without the GitHub App
- [ ] A repo's first-ever embed request shows the placeholder, then the real map once it's ready
- [ ] Security tests pass for hostile file names and response headers
- [ ] The embed builder page works, with copyable Markdown and HTML

## Out of scope

- Push-triggered refresh through the GitHub App (wired in RM-1002; it reuses this stage's code)
- Docs-site plugins (parking lot)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0901 | `embed.svg` endpoint | feature | M | RM-0303, RM-0506 | todo |
| RM-0902 | Freshness checks | feature | S | RM-0901, RM-0502 | todo |
| RM-0903 | `badge.svg` endpoint | feature | S | RM-0307, RM-0901 | todo |
| RM-0904 | Embed builder page | feature | M | RM-0901, RM-0903 | todo |
| RM-0905 | Embed docs page | docs | S | RM-0904 | todo |
| RM-0906 | Embed security and caching tests | chore | S | RM-0903 | todo |

---

### RM-0901 · `embed.svg` endpoint
**Why:** the diagram itself.
**Do:**
- [ ] A route handler at `app/[owner]/[repo]/embed.svg/route.ts`. Options: `theme` (light, dark, auto), `depth`, `focus` (folder), `hide`, `width` (400–1200), `ref`. Validate them all.
- [ ] Load the latest ready snapshot, fetch the graph from storage (with a per-instance LRU), aggregate at folder level (at most 40 boxes), lay it out with ELK in Node, and render with `renderSvg` with the footer "repomind.dev · `sha` · relative date" and `?ref=embed` on the link target.
- [ ] Headers per 05 §20 (cache, ETag, CSP, nosniff). Honor `If-None-Match` with a 304.
- [ ] No snapshot yet: return the placeholder SVG with `max-age=60` and call `ensureSnapshot` at priority 40.
- [ ] Public repos only. Private or blocked repos return a neutral "not available" SVG.
**Done when:**
- [ ] The latency targets in the exit criteria are met in a preview deployment
- [ ] Images render on a real GitHub README in both themes
**Refs:** 04 §3.6 · 04 §4.4 · 05 §20 · 02 §11

### RM-0902 · Freshness checks
**Why:** "auto-updating" must be true without the app installed.
**Do:**
- [ ] On an embed or badge request, if `head_checked_at` is older than 10 minutes:
  - run `lsRefs` HEAD in the background (a non-blocking `after()` task; check the Next.js 16 docs);
  - if the SHA moved, call `ensureSnapshot` at priority 40;
  - set `head_checked_at`.
- [ ] Throttle with a database check plus a per-instance memory guard, so a busy README can't trigger more than one check per 10 minutes.
**Done when:**
- [ ] A test with fake time and fake `lsRefs` shows at most one check per window and an enqueue only on change
**Refs:** 04 §3.6 · 05 §10.3

### RM-0903 · `badge.svg` endpoint
**Why:** small, popular, and a link back to the map.
**Do:**
- [ ] `app/[owner]/[repo]/badge.svg/route.ts` with `metric=files|cycles|packages|map` and an optional `label`, rendered with `renderBadge` (05 §4.5). Same caching and freshness as the embed.
**Done when:**
- [ ] Snapshot tests for each metric; a placeholder badge ("repomind | mapping…") before the first snapshot
**Refs:** 05 §4.5 · 02 §11

### RM-0904 · Embed builder page
**Why:** make adding an embed a 20-second job.
**Do:**
- [ ] `/{owner}/{repo}/embed`:
  - an options form;
  - a live preview on fake GitHub light and dark backgrounds;
  - snippet tabs: Markdown, HTML `<picture>` (02 §11), badge Markdown;
  - Copy buttons that fire `embed_snippet_copied`.
- [ ] An "Add to your README" button on the map page (share menu) that links here.
**Done when:**
- [ ] The copied snippets render correctly when pasted into a test repo's README
**Refs:** 01 §8 F6 · 02 §11

### RM-0905 · Embed docs page
**Why:** answer "why didn't my embed update?" before anyone asks.
**Do:**
- [ ] `/-/docs/embeds`:
  - every option;
  - the light and dark snippets;
  - how freshness works (10 minutes, or instant with the app);
  - GitHub's image cache and how to force a refresh (change a query param such as `&v=2`);
  - the privacy note (public repos only).
**Done when:**
- [ ] Docs reviewed against the real behavior
**Refs:** 04 §3.6

### RM-0906 · Embed security and caching tests
**Why:** embeds render repo-controlled text on other people's pages.
**Do:**
- [ ] Tests:
  - file and folder names containing `<script>`, `"`, `'`, `&`, control characters, and 500-character names produce valid, escaped SVG with no script vectors;
  - responses include the CSP and nosniff headers;
  - the ETag and 304 flow;
  - placeholder caching;
  - private and blocked repos give the neutral SVG.
**Done when:**
- [ ] All pass in CI
- [ ] A manual check of a malicious-name fixture repo in a browser shows no script execution
**Refs:** 07 T8 · 05 §20

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

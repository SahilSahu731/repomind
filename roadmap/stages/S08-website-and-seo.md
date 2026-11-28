# S08 · Website and SEO

> **Goal:** a marketing site that turns visitors into map viewers and installs, an explore gallery, docs, honest legal pages, and search-engine visibility for featured maps.
> **Estimate:** 1.5 weeks · **Depends on:** S06 · **Milestone:** — · **Status:** not started

## Why this stage matters

Launch traffic lands here. The site must explain RepoMind in one screen, prove it with a live map, and push people into the URL swap.

## Exit criteria

- [ ] Landing, explore, docs, legal, and status pages are live, in both themes, and correct at phone width
- [ ] Lighthouse on the landing page: performance ≥ 95, accessibility ≥ 95, LCP ≤ 2.0 s
- [ ] The sitemap lists featured map pages and docs; featured map pages have unique titles, descriptions, and OG images
- [ ] The funnel in 09 §9 is visible in PostHog with real (dev or alpha) data

## Out of scope

- Embed docs (S09), GitHub App docs (S10), CLI and MCP docs (S13)
- Pricing (S17)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0801 | Site chrome: header, footer, layouts | feature | S | RM-0601, RM-0706 | todo |
| RM-0802 | Landing page | feature | L | RM-0801 | todo |
| RM-0803 | Explore page and API | feature | M | RM-0801, RM-0507 | todo |
| RM-0804 | Docs section | feature | M | RM-0801 | todo |
| RM-0805 | Legal, trust, and status pages | feature | S | RM-0801 | todo |
| RM-0806 | SEO: metadata, sitemap, structured data, OG images | feature | M | RM-0604, RM-0306 | todo |
| RM-0807 | Funnel analytics and dashboards | chore | S | RM-0614 | todo |
| RM-0808 | Accessibility and performance audit | chore | S | RM-0802–RM-0806 | todo |

---

### RM-0801 · Site chrome: header, footer, layouts
**Why:** a consistent frame for every marketing and docs page.
**Do:**
- [ ] Header per 02 §10.1:
  - links: Product, Explore, Docs, GitHub (with the star count, cached for 1 hour), Sign in;
  - a **Map a repo** button;
  - 16 px navigation text;
  - a mobile menu.
- [ ] Footer: product links, `/-/` legal links, GitHub, and social links.
- [ ] Layouts for marketing pages, docs pages, and the 404 page (with a repo URL input).
**Done when:**
- [ ] Keyboard and screen-reader navigation work; at phone width, the menu traps focus and Escape closes it
**Refs:** 02 §10 · 02 §4.1

### RM-0802 · Landing page
**Why:** one screen to understand it, try it, and trust it.
**Do:**
- [ ] Sections, per 02 §10.1 and 09 §1:
  1. **Hero:** "See how code is really wired."; the URL-swap explanation; the repo input with example repos; a live mini map of a real featured repo that animates once (reduced motion respected).
  2. **How it works:** 3 steps.
  3. **Computed, not guessed:** what we parse, with a link to the benchmark.
  4. **PR maps:** a real comment screenshot.
  5. **Embeds:** a live embed.
  6. **CLI and MCP:** "coming soon" until S13.
  7. A strip of featured repos.
  8. FAQ (accurate to the current product).
  9. Footer.
- [ ] Copy follows 02 §13 (no buzzwords).
- [ ] Fire `install_cta_clicked` from its calls to action.
**Done when:**
- [ ] Reviewed in both themes, at phone width, and with reduced motion
- [ ] The Lighthouse targets in the exit criteria are met
**Refs:** 02 §10.1 · 02 §13 · 09 §1

### RM-0803 · Explore page and API
**Why:** the browsing entry point and the main source of indexable pages.
**Do:**
- [ ] `GET /api/v1/explore` (featured repos with stats, paginated, filterable by framework, cached for 1 hour).
- [ ] `/explore`: a search box (it accepts `owner/repo` or a URL), framework chips, and a card grid with static SVG mini-map thumbnails (rendered once per snapshot with `@repomind/render` and cached).
**Done when:**
- [ ] Loads in under 1 s with 200 repos
- [ ] Filters work and are kept in the URL
**Refs:** 01 §8 F4 · 05 §9.2

### RM-0804 · Docs section
**Why:** answers that scale better than replying to every question.
**Do:**
- [ ] MDX docs at `/-/docs/[...slug]` with left navigation, an "on this page" list, copyable code blocks, and search (client-side over titles and headings).
- [ ] First pages:
  - Getting started (the URL swap and its URL shapes);
  - Reading the map (the legend);
  - Accuracy and limits (what we resolve, the diagnostics, `.repomind.yml` `analysis` hints, hosted limits);
  - Privacy and data;
  - FAQ.
**Done when:**
- [ ] Every claim matches 01 and 05
- [ ] Every page has a title and description
**Refs:** 01 §13 · 05 §3 · 05 §9.6

### RM-0805 · Legal, trust, and status pages
**Why:** trust, and the law.
**Do:**
- [ ] Move to `/-/privacy`, `/-/terms`, and `/-/status`, with 308 redirects from the old paths.
- [ ] Rewrite the privacy policy from 07 §5 (data inventory, subprocessors, retention, rights) and the terms (fair use, no warranty, takedowns).
- [ ] The status page shows `/api/health` data and recent incidents (from a small MDX list).
**Done when:**
- [ ] Every statement on these pages matches 07 and 08
**Refs:** 07 §5 · 07 §6 · 08 §5

### RM-0806 · SEO: metadata, sitemap, structured data, OG images
**Why:** people search for "<repo> architecture" and "visualize dependencies".
**Do:**
- [ ] Per-map metadata per 09 §7, canonical URLs per 05 §10.5, and `noindex` rules.
- [ ] `sitemap.ts` with featured repos, explore, and docs. `robots.ts` disallows `/api/` and the embed endpoints.
- [ ] JSON-LD `SoftwareApplication` on the landing page.
- [ ] `opengraph-image` per map page: a mini-map PNG from `@repomind/render`, plus the repo name and stats, cached per snapshot.
**Done when:**
- [ ] The Rich Results test passes on the landing page
- [ ] Sharing a map link in Slack or X shows the right card
**Refs:** 09 §7 · 05 §10.5 · 05 §4.3

### RM-0807 · Funnel analytics and dashboards
**Why:** after launch, decisions come from these charts.
**Do:**
- [ ] Add the landing and explore events. Build the PostHog dashboards from 09 §9 and 08 §5: the funnel by source, `map_viewed` by source, time to map p75, the analysis failure share, and W1–W8 retention.
**Done when:**
- [ ] Dashboards exist and show alpha data; links are in 08 §5
**Refs:** 09 §9 · 05 §18

### RM-0808 · Accessibility and performance audit
**Why:** catch problems before thousands of people do.
**Do:**
- [ ] axe and a keyboard-only pass on every page template.
- [ ] Lighthouse on the landing, explore, a map page, and the docs. Fix whatever falls below target.
**Done when:**
- [ ] The exit-criteria targets are met, with the report attached to the PR
**Refs:** 02 §14 · 06 §10–11

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

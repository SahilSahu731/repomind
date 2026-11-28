# 02 · Design system

One visual system for the website, the map viewer, embeds, PR comments, and the extensions. It is implemented as tokens and primitives in `packages/ui` (ticket RM-0601). **Never hard-code a color, size, or duration in a component; use a token.**

## 1. Design principles

1. **Quiet interface, loud data.** Chrome is neutral, so the map's colors mean something.
2. **Clarity before beauty.** If a visual effect makes the map harder to read, remove it.
3. **Folders first.** Show the big picture, reveal detail on request (01 §5).
4. **Fast feels good.** Instant feedback (≤ 100 ms), short purposeful motion, no decorative loading.
5. **Accessible by default.** WCAG 2.2 AA contrast, full keyboard use, an outline view for every map.
6. **The same everywhere.** A map looks like the same product on the web, in a README, in a PR, and in VS Code.

## 2. Brand

| Item | Rule |
|---|---|
| Name | **RepoMind**: one word, capital R and M. Never "Repomind", "Repo Mind", or "RM" in public copy. |
| Motto | *See how code is really wired.* |
| Promise | *Computed, not guessed.* |
| Logo mark | The existing `BrandMark`: four squares joined by short connectors, in `--rm-accent` on light and dark. Minimum size 16 px. Clear space around it equal to one square. |
| Wordmark | Mark plus "RepoMind" in Inter Semibold, letter-spacing −0.02 em. |
| Favicon / app icon | The mark on `--rm-bg` (light) with 2 px padding; already in `src/app/icon.svg`. |
| Social image | Ivory background, wordmark top left, a real mini map of a featured repo, one serif headline. |

## 3. Color

Warm ivory and near-black ink with one clay accent. The palette is defined as semantic tokens; components only use the semantic names.

### 3.1 Core tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--rm-bg` | `#FAF9F5` | `#141413` | Page background |
| `--rm-bg-subtle` | `#F0EEE6` | `#1B1A18` | Bands, hover rows, inactive tabs |
| `--rm-surface` | `#FFFFFF` | `#201F1D` | Cards, panels, inputs |
| `--rm-surface-raised` | `#FFFFFF` | `#282724` | Popovers, menus, dialogs |
| `--rm-surface-sunken` | `#F5F3EC` | `#0E0E0D` | Map canvas, code blocks |
| `--rm-border` | `#E3DFD3` | `#34332F` | Default borders and dividers |
| `--rm-border-strong` | `#CBC6B8` | `#4B4944` | Input borders, focused containers |
| `--rm-text` | `#141413` | `#F5F4EE` | Primary text |
| `--rm-text-2` | `#3D3D3A` | `#D2D0C7` | Secondary text, body copy on marketing |
| `--rm-text-muted` | `#6B6A63` | `#9C9A91` | Meta, captions, placeholders |
| `--rm-text-inverse` | `#FAF9F5` | `#141413` | Text on ink buttons |
| `--rm-accent` | `#D97757` | `#E08A6B` | Brand clay: fills, large shapes, logo |
| `--rm-accent-strong` | `#C6613F` | `#EB9C7E` | Strokes, focus rings, selected outlines (≥ 3:1 on the background) |
| `--rm-accent-text` | `#A8492A` | `#EBA083` | Links and accent text (≥ 4.5:1 on the background) |
| `--rm-accent-subtle` | `#F6E3DA` | `#3A2A23` | Selected rows, accent badges |
| `--rm-success` | `#2F7D4F` | `#5BC48A` | Success text and icons |
| `--rm-warning` | `#8F5B00` | `#E0B050` | Warning text and icons |
| `--rm-danger` | `#C23B3B` | `#F07070` | Errors, destructive actions |
| `--rm-info` | `#2F6FA8` | `#7AB2E6` | Informational text |

Contrast checks behind these choices (light theme on `--rm-bg`): text 18.5:1, text-muted 5.2:1, accent-text 5.5:1, success 4.8:1, warning 5.4:1, danger 5.0:1, info 5.0:1, accent-strong 3.9:1 (strokes only). The brand clay `#D97757` is about 3:1, so **never put body text in `--rm-accent` or white text on it**. Use the ink primary button, or `--rm-accent-text` as the background with white text (5.8:1).

### 3.2 Map colors

| Token | Light | Dark | Meaning |
|---|---|---|---|
| `--rm-edge` | `rgb(20 20 19 / .28)` | `rgb(245 244 238 / .26)` | Default import arrow |
| `--rm-edge-strong` | `rgb(20 20 19 / .60)` | `rgb(245 244 238 / .60)` | Hovered arrow |
| `--rm-dep-out` | `#C6613F` | `#EB9C7E` | Dependencies of the selected node (what it imports) |
| `--rm-dep-in` | `#3E7CB1` | `#7AB2E6` | Dependents of the selected node (what imports it) |
| `--rm-cycle` | `#C23B3B` | `#F07070` | Edges and rings in a cycle |
| `--rm-added` | `#2F8F5B` | `#5BC48A` | Diff: added |
| `--rm-removed` | `#9C9A91` | `#6F6D66` | Diff: removed (drawn dashed and faded, with a "−" marker) |
| `--rm-changed` | `#B7791F` | `#E0B050` | Diff: changed file, or a file whose dependencies changed |
| `--rm-external` | `#6B6A63` | `#9C9A91` | External package outline (dashed) |

**Folder group palette.** Top-level folders get a hue, assigned by size: the largest gets group-1, and colors cycle after 8. Fills use the hue as a tint (light 14% alpha, dark 22%). Strokes use the solid color. Nested folders keep their parent's hue at a lighter tint. Labels always stay `--rm-text`, so color is never the only way to tell groups apart.

| Token | Light stroke | Dark stroke |
|---|---|---|
| `--rm-group-1` clay | `#C6613F` | `#EB9C7E` |
| `--rm-group-2` sage | `#5E7F4E` | `#9DC28A` |
| `--rm-group-3` sky | `#3E7CB1` | `#7AB2E6` |
| `--rm-group-4` plum | `#8A5A9E` | `#C79BDB` |
| `--rm-group-5` ochre | `#9A7412` | `#E0B050` |
| `--rm-group-6` teal | `#2F8378` | `#6CCBBE` |
| `--rm-group-7` rose | `#B04A68` | `#E98AA6` |
| `--rm-group-8` slate | `#5F6875` | `#A7B0BD` |

Before shipping, check the palette with a color-blindness simulator (deuteranopia, protanopia, tritanopia). Selection, cycles, and diffs always add a second signal (line style, ring, or icon) on top of color.

## 4. Typography

| Role | Family | Fallback stack | Where |
|---|---|---|---|
| Sans (UI and body) | **Inter** (variable) | `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` | Everything by default |
| Serif (display) | **Source Serif 4** (variable, optical sizes) | `Georgia, "Times New Roman", serif` | Marketing and docs headlines only, never in the app UI |
| Mono | **Geist Mono** | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | File paths, code, numbers in tables |

- Load fonts with `next/font` (self-hosted, `display: swap`, Latin subset), exposed as `--font-sans`, `--font-serif`, `--font-mono`.
- We do **not** use Anthropic's fonts: they are proprietary. Inter and Source Serif 4 are open (SIL OFL) and give a similar warm, editorial feel.
- **Embeds and SVGs** cannot rely on web fonts inside `<img>`, so they use the system stacks above.

### 4.1 Type scale

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | `clamp(2.75rem, 6vw, 4.5rem)` / 1.05 | Serif 400 | Landing hero only |
| `h1` | `clamp(2.25rem, 4vw, 3rem)` / 1.1 | Serif 400 (marketing), Sans 600 (app) | Page titles |
| `h2` | `clamp(1.75rem, 3vw, 2.25rem)` / 1.15 | Serif 400 (marketing), Sans 600 (app) | Section titles |
| `h3` | 1.5rem / 1.25 | Sans 600 | Card titles |
| `h4` | 1.25rem / 1.35 | Sans 600 | Panel titles |
| `body-lg` | 1.125rem / 1.6 | Sans 400 | Marketing paragraphs |
| `body` | 1rem / 1.5 | Sans 400 | Default text, **navigation links** |
| `ui` | 0.875rem / 1.45 | Sans 500 | App controls, panel content, buttons (sm) |
| `small` | 0.8125rem / 1.4 | Sans 400 | Meta lines |
| `caption` | 0.75rem / 1.35 | Sans 500, +0.02 em | Legend, labels, badges |
| `mono` | 0.8125rem / 1.5 | Mono 400 | Paths and code |

Rules: navigation links are 16 px; never use text smaller than 12 px; letter-spacing on serif headings is −0.02 em; use tabular numbers (`font-variant-numeric: tabular-nums`) in stats and tables.

## 5. Space, size, and layout

- **Spacing scale (px):** 0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128. These are Tailwind's 4 px steps.
- **Breakpoints:** Tailwind defaults: `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536.
- **Containers:** marketing content max 1200 px; reading text max 68 ch; side gutter at least 16 px on phones and 24 px from `md`.
- **App shell:**
  - top bar 56 px;
  - map summary strip 40 px;
  - details panel 360 px (resizable 300–520), which becomes a bottom sheet below `md`;
  - command palette 640 px wide.
- **Radius:** `xs` 4 (chips), `sm` 6 (file nodes), `md` 8 (buttons, inputs), `lg` 12 (cards, groups), `xl` 16 (panels), `2xl` 24 (marketing media), `full` (pills, avatars).
- **Shadows (light):**
  - `sm`: `0 1px 2px rgb(20 20 19 / .06)`
  - `md`: `0 4px 16px -4px rgb(20 20 19 / .12)`
  - `lg`: `0 16px 48px -12px rgb(20 20 19 / .22)`
  - In dark, rely on borders and `--rm-surface-raised` instead of shadows.
- **Z-index:** base 0 · sticky 10 · header 40 · dropdown 50 · overlay 60 · dialog 70 · toast 80 · tooltip 90.

## 6. Icons

[lucide-react](https://lucide.dev) only. Stroke 1.5 px. Sizes: 16 (inline, buttons), 20 (toolbar), 24 (empty states). Icons inherit `currentColor`. Every icon-only button has an `aria-label` and a tooltip.

Standard icons:

| Meaning | Icon |
|---|---|
| Folder | `Folder` |
| File | `FileCode2` |
| Package | `Package` |
| Entry point | `LogIn` |
| Cycle | `RefreshCcw` |
| Hotspot | `Flame` |
| Test | `FlaskConical` |
| Config | `Settings2` |
| Search | `Search` |
| Share | `Link2` |
| Open on GitHub | `Github` + `ArrowUpRight` |
| Path finder | `Route` |

## 7. Motion

| Token | Duration | Use |
|---|---|---|
| `--rm-dur-instant` | 80 ms | Color and hover changes |
| `--rm-dur-fast` | 150 ms | Popovers, tooltips |
| `--rm-dur-base` | 220 ms | Panels, sheets, tabs |
| `--rm-dur-slow` | 320 ms | Map layout transitions (nodes moving to new positions) |
| `--rm-dur-slower` | 600 ms | Marketing reveals only |

Easing: `--rm-ease-out: cubic-bezier(.2, .7, .2, 1)` for entering, `--rm-ease-in-out: cubic-bezier(.65, 0, .35, 1)` for moving.

Rules:
- Animate only `opacity` and `transform`.
- Map transitions animate only when 300 or fewer nodes move; otherwise they jump.
- No looping animation in the app except progress indicators.
- Under `prefers-reduced-motion: reduce`, durations drop to 0 except opacity fades (≤ 120 ms).
- The marketing hero may animate a live mini map once on load.

## 8. Components

All components live in `packages/ui`. Each one supports these states: default, hover, `focus-visible` (2 px `--rm-accent-strong` ring, 2 px offset), active, disabled, loading. Each also works in light and dark.

| Component | Variants and notes |
|---|---|
| **Button** | `primary` (ink background, inverse text; one per view), `secondary` (surface, border), `ghost` (toolbar), `accent` (`--rm-accent-text` background, white text; rare, such as the "Install GitHub App" call to action), `danger`. Sizes: sm 32 px / 13 px text, md 40 px / 15 px, lg 48 px / 16 px. Loading keeps the width and shows a spinner with `aria-busy`. |
| **Input** | 40 px tall, `--rm-border-strong` border, `md` radius. The **repo URL input** has a muted `github.com/` prefix, accepts a full URL or `owner/repo`, normalizes on paste, and submits on Enter. |
| **Select, Checkbox, Switch, Radio** | Native semantics, styled. |
| **Tabs** | Underline style; keyboard arrows move between tabs. |
| **Tooltip** | 400 ms delay, `caption` text, never holds the only copy of important information. |
| **Popover / Dropdown menu** | `--rm-surface-raised`, `md` shadow, closes on Escape and on outside click. |
| **Dialog** | Focus trapped; Escape closes; a destructive confirm needs typed confirmation for account deletion. |
| **Command palette** | ⌘K / Ctrl+K. File search first, then commands. Arrow keys plus Enter. Shows key hints. |
| **Toast** | Bottom right, 4 s, at most 3 stacked, `role="status"`. Errors stay until dismissed. |
| **Badge / Chip** | neutral, accent, success, warning, danger; `caption` text. |
| **Card** | `--rm-surface`, `lg` radius, `--rm-border`. Hover lifts by 2 px only when the card is a link. |
| **Panel / Sheet** | The details panel; a bottom sheet on phones with drag handle and three snap points. |
| **Kbd** | Mono `caption`, 1 px border, for key hints. |
| **Path** | Mono text with middle truncation (`src/…/auth/session.ts`) and the full path in a tooltip; copy on click. |
| **Stat** | A number in tabular `h4`, label in `caption` muted. |
| **Progress steps** | The analysis checklist: step name, status icon (pending, running, done, failed), live counts, elapsed time. |
| **Empty state** | Icon (24), one sentence, one action. |
| **Error state** | What happened (one sentence), what to do (button), error code in `caption` muted. |
| **Skeleton** | Neutral blocks matching the final layout; shimmer off under reduced motion. |
| **Banner** | Full-width info or warning strip, such as "Showing an older map. Updating…" |

## 9. Map visual language

### 9.1 Nodes

| Node | Shape | Content |
|---|---|---|
| **Folder group** (collapsed) | `lg` rounded rectangle, group tint fill, 1 px group stroke | Folder name (`ui` semibold), file count chip, chevron |
| **Folder group** (expanded) | A container with a header bar; children are laid out inside | Name, count, collapse button |
| **File** | `sm` rounded rectangle, `--rm-surface` fill, `--rm-border` stroke, 180 × 44 px (compact 160 × 28) | File name (`ui`), parent path (`caption` muted, middle-truncated), kind icon |
| **External package** | Pill, dashed `--rm-external` border, no fill | `Package` icon and package name in mono. All packages sit in one "Packages" group. |
| **Entry point** | File node with a `LogIn` badge on the left edge | |
| **Hotspot** | File node with a `Flame` badge when it is in the repo's top 10 by fan-in | |
| **Test / story / config** | File node at 80% opacity with its kind icon (hidden by default filters) | |
| **Barrel** | File node with a stacked-layers icon; can be collapsed into its folder | |

### 9.2 Edges

- Arrows point **from the importer to the imported file** ("A depends on B" means A → B). The arrowhead sits at B.

| Edge type | Line style |
|---|---|
| Static import | Solid 1.25 px |
| Dynamic import | Dashed `6 4` |
| `require` | Solid, same as static |
| Type-only import | Dotted `1 4` at 60% opacity |
| Aggregated (folder → folder) | Width `1 + log2(count)`, capped at 6 px; the count shows on hover |

- Bundled edges use orthogonal routing from the layout engine. Avoid edge crossings over node labels.

### 9.3 States

| State | Look |
|---|---|
| Hover a node | Its edges switch to `--rm-edge-strong`; tooltip with full path and counts |
| Selected node | 2 px `--rm-accent-strong` outline. Outgoing edges in `--rm-dep-out`, incoming edges in `--rm-dep-in`. Unrelated nodes fade to 35% opacity. |
| Path highlight | Path nodes outlined, path edges 2.5 px `--rm-accent-strong`, step numbers on the edges |
| Cycle highlight | Edges in `--rm-cycle`; nodes get a red ring and a `RefreshCcw` badge |
| Diff mode | Added items have `--rm-added` and a "+" badge. Removed items are dashed `--rm-removed` with "−". Changed files have an `--rm-changed` outline. |
| Rule violation | The edge is `--rm-danger` with a small warning badge at its midpoint |

### 9.4 Zoom and density

| Zoom | What shows |
|---|---|
| ≥ 0.6 | Everything |
| 0.35–0.6 | File parent paths hide |
| 0.2–0.35 | File labels hide; folder labels stay |
| < 0.2 | Only folders and aggregated edges |

- Target 300 or fewer visible nodes; hard cap 600. Past the cap, the viewer collapses the largest folders and shows: "Collapsed 4 big folders to keep the map readable."
- **Legend** (bottom left, collapsible) explains node types, edge styles, and colors. **Minimap** (bottom right, 160 × 100). **Controls:** zoom in, zoom out, fit, toggle direction (left-to-right or top-to-bottom), reset.

## 10. Page templates

### 10.1 Landing (desktop)

```
┌────────────────────────────────────────────────────────────────────┐
│ ▣ RepoMind    Product  Explore  Docs  GitHub ★1.2k    Sign in  [Map a repo] │
├────────────────────────────────────────────────────────────────────┤
│                                                                    │
│  See how code is                    ┌──────────────────────────┐   │
│  really wired.                      │  live mini map of a      │   │
│                                     │  featured repo (real     │   │
│  Swap github.com for repomind.dev   │  data, animates once)    │   │
│  and get an exact, interactive map  └──────────────────────────┘   │
│                                                                    │
│  [ github.com/ │ owner/repo           ] [Map it →]                 │
│  Try: vercel/next.js · shadcn-ui/ui · honojs/hono                  │
├────────────────────────────────────────────────────────────────────┤
│  How it works (3 steps) · Computed, not guessed · PR maps          │
│  Embeds · CLI and MCP · Explore strip · FAQ · Footer               │
└────────────────────────────────────────────────────────────────────┘
```

### 10.2 Map viewer (desktop)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ ▣  vercel / next.js  @ canary · a1b2c3d ▾       [⌘K Search files]  ⧉ Share  ◐  ☺ │
├─────────────────────────────────────────────────────────────────────────────┤
│ 2,431 files · 9,812 imports · 312 packages · 3 cycles · 14 entry points  [Map|Outline|Cycles|Hotspots] │
├──────────────────────────────────────────────────────────┬──────────────────┤
│                                                          │ lib/auth.ts      │
│   ┌─ packages/next ───────────────────────┐              │ TypeScript · 214 │
│   │  ┌ server ┐ ═════▶ ┌ client ┐         │   ┌ docs ┐   │ ──────────────── │
│   │  └────────┘        └────────┘         │   └──────┘   │ Imports (6)      │
│   └───────────────────────────────────────┘              │ Imported by (23) │
│                                                          │ In a cycle: no   │
│ [Legend ▴]                                   [minimap]   │ [Open on GitHub] │
│ [+] [−] [Fit] [⇄]                                        │ [Peek source]    │
└──────────────────────────────────────────────────────────┴──────────────────┘
```

### 10.3 Map viewer (phone)

The top bar collapses to the repo name and a menu. The **Outline** view is the default. The map is available as a tab with pan and zoom. Details open as a bottom sheet.

### 10.4 Analyzing state

The same shell as the map. In the canvas area: a progress-steps card ("Downloading · Reading 1,204 files · Resolving imports 830/1,204 · Building map"), elapsed time, a line saying "You can leave this page; we'll keep working," and below it three featured maps to browse while waiting.

### 10.5 Other pages

| Page | Layout |
|---|---|
| **PR diff** (`/owner/repo/pull/12`) | Map shell in diff mode. The left panel lists changes (new edges, new packages, cycles, impact); clicking an item focuses it. |
| **Embed builder** | Left: options form. Right: live preview on a GitHub-like light/dark background. Below: snippet tabs (Markdown, HTML `<picture>`) with Copy. |
| **Explore** | Search input, framework filter chips, a grid of cards (mini-map thumbnail, `owner/repo`, stars, files, cycles). |
| **Dashboard** | Connected repositories (per-repo toggles), followed repositories, tours, and an "Install GitHub App" card when nothing is connected. |
| **Login** | Left: logo, serif headline, one card with **Continue with GitHub**, fine print. Right: a calm visual panel. Bottom sheet style on phones. |
| **Docs** | Left nav, content column at 68 ch max, right "on this page" nav from `xl`. |
| **404 / error** | Short sentence, a link home, and a repo URL input. |

## 11. Embeds and badges

- **Embed SVG:**
  - default 800 × 480 viewBox; width set by `?width=` (400–1200);
  - folder-level layout only (at most 40 boxes);
  - group tints from the palette; system fonts;
  - footer: "repomind.dev · `a1b2c3d` · 2 days ago" in `caption` muted.
- **Themes:**
  - `light`;
  - `dark`;
  - `auto`, which uses `@media (prefers-color-scheme: dark)` inside the SVG.
  - The builder recommends this `<picture>` snippet for GitHub:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://repomind.dev/owner/repo/embed.svg?theme=dark">
  <img alt="Architecture map of owner/repo" src="https://repomind.dev/owner/repo/embed.svg?theme=light">
</picture>
```

- **Badge:** shields-style, 20 px tall, left label "repomind" on ink and right value on the matching status color (for example, "0 cycles" in success green and "3 cycles" in warning).

## 12. PR comment style

- Title: `### RepoMind · Architecture changes`.
- The first line is a plain summary with numbers.
- At most one Mermaid diagram, at most 25 nodes.
- Lists as tables, at most 10 rows each, then "…and N more" with a link.
- Paths always in backticks, which also prevents accidental `@mentions` and links.
- A small set of symbols only: ➕ added, ➖ removed, 🔁 cycle, 📦 package, ⚠️ rule violation.
- The footer is one `<sub>` line: commit, link to the interactive diff, settings link.
- The full template is in 05 §11.3.

## 13. Voice and microcopy

- **Plain, short, exact.** Say what it is: "RepoMind maps how your files import each other."
- **Numbers over adjectives:** "3 new cycles", not "some issues".
- **Use:** map, file, folder, imports, depends on, used by, package, cycle, entry point.
- **Avoid:** AI-powered, revolutionary, seamless, unlock, leverage, supercharge, magic, blazing.
- **Numbers:** exact with separators in the app (2,431); compact on badges (2.4k).
- **Dates:** relative ("2 days ago"), with the absolute date and time in a tooltip.
- **Errors** state what happened and what to do: "We couldn't find `vercel/nextjs` on GitHub. Check the name, or [open GitHub search](…)." The error code goes in small text below.
- **Buttons start with a verb:** Map a repo, Install GitHub App, Copy embed, Find path.
- **Empty states give the next step:** "No connected repositories yet. Install the GitHub App to get a map on every pull request."

## 14. Accessibility checklist

- Text contrast ≥ 4.5:1; large text and UI strokes ≥ 3:1. Use the tokens above, which are already checked.
- Every interactive element is reachable by keyboard and has a visible focus ring.
- The map canvas is keyboard navigable:
  - Tab enters the canvas;
  - arrow keys move between neighbors of the focused node;
  - Enter selects; Space expands or collapses; Escape clears.
- Every map has the **Outline** view as a full alternative for screen readers, with `aria-level`, counts, and links.
- Live regions announce analysis progress and selection changes politely.
- Respect `prefers-reduced-motion` and `prefers-color-scheme`. A theme toggle (System, Light, Dark) is available and has no flash on load.
- Touch targets are at least 40 × 40 px.
- Automated checks: axe in Playwright on every page template (06 §9).

## 15. Tokens as code

The source of truth is `packages/ui/src/tokens.css`. Tailwind v4 maps the variables in `@theme`.

```css
:root {
  --rm-bg: #FAF9F5;         --rm-bg-subtle: #F0EEE6;
  --rm-surface: #FFFFFF;    --rm-surface-raised: #FFFFFF;  --rm-surface-sunken: #F5F3EC;
  --rm-border: #E3DFD3;     --rm-border-strong: #CBC6B8;
  --rm-text: #141413;       --rm-text-2: #3D3D3A;  --rm-text-muted: #6B6A63;  --rm-text-inverse: #FAF9F5;
  --rm-accent: #D97757;     --rm-accent-strong: #C6613F;  --rm-accent-text: #A8492A;  --rm-accent-subtle: #F6E3DA;
  --rm-success: #2F7D4F;    --rm-warning: #8F5B00;  --rm-danger: #C23B3B;  --rm-info: #2F6FA8;
  --rm-edge: rgb(20 20 19 / .28);  --rm-edge-strong: rgb(20 20 19 / .60);
  --rm-dep-out: #C6613F;    --rm-dep-in: #3E7CB1;   --rm-cycle: #C23B3B;
  --rm-added: #2F8F5B;      --rm-removed: #9C9A91;  --rm-changed: #B7791F;  --rm-external: #6B6A63;
  --rm-dur-instant: 80ms;   --rm-dur-fast: 150ms;   --rm-dur-base: 220ms;  --rm-dur-slow: 320ms;  --rm-dur-slower: 600ms;
  --rm-ease-out: cubic-bezier(.2, .7, .2, 1);  --rm-ease-in-out: cubic-bezier(.65, 0, .35, 1);
  color-scheme: light;
}

:root[data-theme="dark"] {
  --rm-bg: #141413;         --rm-bg-subtle: #1B1A18;
  --rm-surface: #201F1D;    --rm-surface-raised: #282724;  --rm-surface-sunken: #0E0E0D;
  --rm-border: #34332F;     --rm-border-strong: #4B4944;
  --rm-text: #F5F4EE;       --rm-text-2: #D2D0C7;  --rm-text-muted: #9C9A91;  --rm-text-inverse: #141413;
  --rm-accent: #E08A6B;     --rm-accent-strong: #EB9C7E;  --rm-accent-text: #EBA083;  --rm-accent-subtle: #3A2A23;
  --rm-success: #5BC48A;    --rm-warning: #E0B050;  --rm-danger: #F07070;  --rm-info: #7AB2E6;
  --rm-edge: rgb(245 244 238 / .26);  --rm-edge-strong: rgb(245 244 238 / .60);
  --rm-dep-out: #EB9C7E;    --rm-dep-in: #7AB2E6;   --rm-cycle: #F07070;
  --rm-added: #5BC48A;      --rm-removed: #6F6D66;  --rm-changed: #E0B050;  --rm-external: #9C9A91;
  color-scheme: dark;
}
/* "System" theme: the same dark values inside @media (prefers-color-scheme: dark) for :root:not([data-theme="light"]). */
```

Group palette tokens (`--rm-group-1` … `--rm-group-8`) follow the table in §3.2.

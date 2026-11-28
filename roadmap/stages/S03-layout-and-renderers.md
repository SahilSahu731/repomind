# S03 · Layout and renderers

> **Goal:** any graph can be turned into a readable folders-first layout, and from there into SVG, Mermaid, DOT, PNG, and badges, all looking like the design system.
> **Estimate:** 1 week · **Depends on:** RM-0201, RM-0210 · **Milestone:** M1 (with S02) · **Status:** not started

## Why this stage matters

The viewer, embeds, PR comments, OG images, and the CLI exports all draw from the same layout. Building it once, deterministic and tested, keeps every surface consistent.

## Exit criteria

- [ ] For all 20 benchmark repos, `pnpm analyze <repo> --svg out.svg` produces a readable folder-level diagram (checked by eye; screenshots attached to the PR)
- [ ] Layout of 300 visible nodes takes ≤ 500 ms in a Web Worker; 40-node embed layout takes ≤ 150 ms in Node
- [ ] Mermaid output parses with Mermaid's parser for every fixture
- [ ] Renderers escape hostile file names (tests with `<script>`, quotes, backticks, `@mentions`, very long names)

## Out of scope

- Interactive canvas (S06)
- HTTP endpoints for embeds (S09)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0301 | Aggregation: choosing what is visible | feature | L | RM-0210 | todo |
| RM-0302 | ELK layout for browser and Node | feature | M | RM-0301 | todo |
| RM-0303 | SVG renderer | feature | M | RM-0302 | todo |
| RM-0304 | Mermaid renderer | feature | S | RM-0301 | todo |
| RM-0305 | DOT and JSON exports | feature | S | RM-0301 | todo |
| RM-0306 | PNG rasterization | feature | S | RM-0303 | todo |
| RM-0307 | Badge renderer | feature | S | — | todo |

---

### RM-0301 · Aggregation: choosing what is visible
**Why:** folders-first is what makes big repos readable.
**Do:**
- [ ] In `@repomind/layout`, build the folder tree and implement 05 §4.1:
  - initial depth (≤ 60 items) and merging of single-child folders;
  - visibility from the expanded set, filters, and focus with depth;
  - lifting and merging edges with `count` and flags;
  - the packages group with the top 30;
  - the 600-node cap with auto-collapse and a report of what was collapsed.
- [ ] A `diff` mode that takes a `GraphDiff` and marks added, removed, and changed items.
**Done when:**
- [ ] Unit tests cover each rule
- [ ] For the benchmark repos, the initial view has 40–60 items (or all items, if fewer)
- [ ] Results are stable for the same input
**Refs:** 05 §4.1 · 02 §9.4

### RM-0302 · ELK layout for browser and Node
**Why:** deterministic, layered, architecture-style positions.
**Do:**
- [ ] Wrap `elkjs` with the options in 05 §4.2 and node sizes from the design system. Sort the input.
- [ ] Use the worker build in browsers and in-process in Node. Cache by a structural hash.
- [ ] Support both directions (right and down).
**Done when:**
- [ ] Same input gives the same coordinates across 10 runs
- [ ] The timing budgets in the exit criteria are met
**Refs:** 05 §4.2 · ADR-009

### RM-0303 · SVG renderer
**Why:** embeds, OG images, and exports need a static picture that matches the app.
**Do:**
- [ ] `renderSvg(layout, options)` per 05 §4.3:
  - themes light, dark, and auto, with tokens from 02 §15;
  - group palette, edge styles, and middle truncation;
  - a footer slot;
  - minified output.
- [ ] `escapeXml()`, and strip control characters.
**Done when:**
- [ ] SVG snapshot tests for 5 fixtures in each theme
- [ ] Hostile-name tests pass
- [ ] A typical 40-box output is ≤ 60 KB
**Refs:** 05 §4.3 · 02 §11 · 07 T8

### RM-0304 · Mermaid renderer
**Why:** GitHub renders Mermaid natively in PR comments, so there is no image hosting needed.
**Do:**
- [ ] `renderMermaid(visible, options)` per 05 §4.4: label escaping, `classDef` styles for added, cycle, and changed, `linkStyle` for added edges, and a 25-node cap with a "trimmed" flag.
**Done when:**
- [ ] The output for every fixture parses with `@mermaid-js/parser` (or Mermaid's parse function) in tests
- [ ] Hostile labels can't break out of quotes
**Refs:** 05 §4.4 · 07 T9

### RM-0305 · DOT and JSON exports
**Why:** power users and other tools want standard formats.
**Do:**
- [ ] `renderDot(visible)` per 05 §4.6. `exportJson(graph)` uses the stable serializer.
**Done when:**
- [ ] DOT output is accepted by `dot -Tsvg` in a CI step (Graphviz installed in the job)
**Refs:** 05 §4.6

### RM-0306 · PNG rasterization
**Why:** OG images and some exports need PNG.
**Do:**
- [ ] `renderPng(svg, { width })` with `@resvg/resvg-js` and bundled Inter font files.
**Done when:**
- [ ] A PNG snapshot (or pixel-diff tolerance) test passes on Linux CI
- [ ] Text renders with Inter
**Refs:** 05 §4.3

### RM-0307 · Badge renderer
**Why:** small shields-style badges for READMEs.
**Do:**
- [ ] `renderBadge({ label, value, color })` per 05 §4.5, with a Verdana 11 px width table.
**Done when:**
- [ ] Snapshot tests for each metric and color
- [ ] Width matches shields.io within 2 px for sample strings
**Refs:** 05 §4.5 · 02 §11

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

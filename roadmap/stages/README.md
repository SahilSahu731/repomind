# Stages and tickets

The whole plan as 18 stages (S00–S17). Each stage has one goal, measurable exit criteria, and numbered tickets. Work through them in order. This is how we avoid getting lost.

## 1. Board

Update the **Status** column when a stage starts or finishes. Ticket statuses live in each stage file.

| Stage | Goal | Estimate | Depends on | Milestone | Status |
|---|---|---|---|---|---|
| [S00 · Groundwork](S00-groundwork.md) | Save the old work, claim names, remove retired features, de-risk the core technology | 3–4 days | — | — | **next** |
| [S01 · Monorepo](S01-monorepo.md) | The new structure installs, builds, tests, and deploys | 1 week | S00 | **M0** | not started |
| [S02 · Core engine](S02-core-engine.md) | Accurate, fast, deterministic JS/TS graphs | 3 weeks | S01 | — | not started |
| [S03 · Layout and renderers](S03-layout-and-renderers.md) | Readable layouts; SVG, Mermaid, DOT, PNG, badges | 1 week | S02 (RM-0201, RM-0210) | **M1** | not started |
| [S04 · Data and storage](S04-data-and-storage.md) | New schema, job queue, artifact store | 1 week | S01 (can run beside S02) | — | not started |
| [S05 · Worker pipeline](S05-worker-pipeline.md) | Hosted analysis from request to stored graph | 1.5 weeks | S02, S04 | — | not started |
| [S06 · Map viewer](S06-map-viewer.md) | The URL-swap map, then a private alpha | 3 weeks | S03, S05 | **M2** | not started |
| [S07 · Accounts](S07-accounts.md) | GitHub sign-in on the new schema, dashboard, settings | 3–4 days | S04 (can run beside S06) | — | not started |
| [S08 · Website and SEO](S08-website-and-seo.md) | Landing, explore, docs, legal, SEO, funnel | 1.5 weeks | S06 | — | not started |
| [S09 · Embeds and badges](S09-embeds-and-badges.md) | README diagrams that update themselves | 1 week | S03, S05 (can run beside S08) | — | not started |
| [S10 · GitHub App and PR maps](S10-github-app-pr-maps.md) | An architecture summary on every PR | 2 weeks | S05, S07 | — | not started |
| [S11 · Launch v1.0](S11-launch.md) | Open source and public launch | 1 week (+2-week beta inside) | S08, S09, S10 | **M3** | not started |
| [S12 · Rules and compare](S12-rules-and-compare.md) | `.repomind.yml` in PRs; compare any two refs | 2 weeks | S11 | v1.1 | not started |
| [S13 · CLI and MCP](S13-cli-and-mcp.md) | Local map, CI checks, MCP for AI agents | 3 weeks | S11 (S12 for `check`) | **M4** | not started |
| [S14 · Extensions](S14-extensions.md) | Browser and VS Code extensions | 3 weeks | S13 | **M5** | not started |
| [S15 · Retention features](S15-retention.md) | Follow, weekly digest, tours | 2 weeks | S11 | v1.4 | not started |
| [S16 · More languages](S16-languages.md) | Python with the same accuracy bar | 3 weeks | S11 | **M6** | not started |
| [S17 · Monetization](S17-monetization.md) | Paid plans for private repos and teams, **only after the gate** | 2–3 weeks | Gate in ADR-016 | **M7** | not started |

After launch, the order of S12–S16 can change based on the numbers (README rule 7). Record any change here with the date and the reason.

## 2. Milestones

| Milestone | When | Proof |
|---|---|---|
| **M0 · Foundation ready** | End of S01 | A fresh clone runs `pnpm install && pnpm check` green; web deploys from `apps/web` |
| **M1 · Engine proven** | End of S03 | 20-repo benchmark ≥ 99% agreement; readable SVG for every benchmark repo |
| **M2 · Private alpha** | End of S06 | 20+ invited testers have used the URL-swap map; top 10 issues fixed |
| **M3 · Public launch v1.0** | End of S11 | Launch checklist done; posts live; first-week review written |
| **M4 · Local tools** | End of S13 | `repomind` and `@repomind/mcp` on npm; MCP tested in two clients |
| **M5 · Everywhere** | End of S14 | Extensions live in the Chrome, Firefox, VS Code, and Open VSX stores |
| **M6 · Second language** | End of S16 | Python benchmark passes; Python maps live |
| **M7 · First revenue** | S17 | First paying customer |

## 3. Timeline (estimate)

The chart assumes one focused developer working with AI agents, with no slips. Real dates will move: update the chart at every stage start.

```mermaid
gantt
  title RepoMind plan (estimates)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  excludes weekends
  section Foundation
  S00 Groundwork             :s00, 2026-12-07, 4d
  S01 Monorepo (M0)          :s01, after s00, 5d
  section Engine
  S02 Core engine            :s02, after s01, 15d
  S03 Layout and renderers   :s03, after s02, 5d
  section Hosted
  S04 Data and storage       :s04, after s01, 5d
  S05 Worker pipeline        :s05, after s02, 8d
  section Product
  S06 Map viewer (M2)        :s06, after s03, 15d
  S07 Accounts               :s07, after s05, 3d
  S08 Website and SEO        :s08, after s06, 8d
  S09 Embeds and badges      :s09, after s06, 5d
  S10 GitHub App and PR maps :s10, after s09, 10d
  section Launch
  S11 Launch v1.0 (M3)       :s11, after s10, 5d
  section After launch
  S12 Rules and compare      :s12, after s11, 10d
  S13 CLI and MCP (M4)       :s13, after s12, 15d
  S14 Extensions (M5)        :s14, after s13, 15d
  S15 Retention features     :s15, after s13, 10d
  S16 More languages (M6)    :s16, after s14, 15d
```

## 4. Ticket format

Ticket ids are `RM-SSNN`: two digits for the stage, two for the ticket (RM-0206 is stage 02, ticket 06). **Ids are never reused.** A new ticket gets the next free number in its stage, even if it is added late.

Each stage file starts with a table, which is **the source of truth for status**:

```markdown
| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0206 | Resolver | feature | L | RM-0204, RM-0205 | todo |
```

Then each ticket in full:

```markdown
### RM-0206 · Resolver
**Why:** one or two sentences on the problem this solves.
**Do:**
- [ ] concrete step
- [ ] concrete step
**Done when:**
- [ ] a checkable, ideally automated, condition
- [ ] another
**Refs:** 05 §3.6 · ADR-003
```

| Field | Values |
|---|---|
| Type | `feature`, `chore`, `spike` (time-boxed research whose output is a written report), `bug`, `docs` |
| Size | **S** ≤ half a day · **M** ≤ 2 days · **L** ≤ 5 days. Anything bigger must be split. |
| Status | `todo` · `doing` · `review` · `done` · `blocked` (write why in the ticket) · `dropped` (write why) |

## 5. Workflow for one ticket

1. **Pick** the lowest-numbered `todo` ticket in the current stage whose dependencies are `done`. The stage file says which tickets may run in parallel.
2. **Check it is ready** (Definition of Ready, §6). If not, fix the ticket first.
3. **Set status to `doing`**, create the branch `rm-0206-resolver`, and work.
4. **Open a PR** titled `RM-0206 · Resolver` using the PR template (06 §12). Set status to `review`.
5. **Merge** when CI is green and the review is done (self-review with 06 §13 if working solo). Set status to `done`.
6. If the work revealed new tasks, add them as new tickets (next free id) or to the parking lot. Never stuff them into the current PR.

## 6. Definition of Ready

A ticket can be started when:
- its **Why**, **Do**, and **Done when** are concrete enough that someone new could do it;
- it is size L or smaller;
- its dependencies are `done`;
- the doc sections in **Refs** exist and match the ticket.

## 7. Definition of Done

See 06 §14. In short:
- every **Done when** box is checked;
- merged with CI green;
- tests include a failure case;
- docs match the behavior;
- UI is checked for themes, phone width, keyboard, and axe;
- hosted work is checked on preview or production;
- status is `done`.

## 8. Starting and finishing a stage

**Starting a stage:**
- [ ] The previous stage's exit criteria are met (or the dependency rules above allow overlap)
- [ ] Re-read the stage goal; adjust tickets if anything learned earlier changes them
- [ ] Split any ticket that now looks bigger than L
- [ ] Mark the stage `active` in the board (§1) and in [../README.md](../README.md)
- [ ] Re-read the risk register (10 §1)

**Finishing a stage:**
- [ ] Every exit criterion is met, with evidence (PR links, numbers, screenshots) written under it
- [ ] Every ticket is `done` or `dropped` (with a reason)
- [ ] Write the stage retro at the bottom of the stage file: keep, change, drop
- [ ] Mark the stage `done` in the board and update the current-status table in [../README.md](../README.md)

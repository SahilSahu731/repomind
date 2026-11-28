# RepoMind roadmap

This folder is the single source of truth for **what RepoMind is, how it is built, and what to do next**.
If the code and these docs disagree, fix one of them in the same pull request.

## RepoMind in one paragraph

Swap `github.com` for `repomind.dev` in any repository URL and you get an interactive map of how its files depend on each other. The map is **computed by parsing the real import statements, not guessed by AI**, so it is exact, repeatable, and cheap to run. The same engine posts an architecture summary on every pull request, keeps a diagram in your README up to date, and runs on your own machine through a CLI, an MCP server for AI coding agents, and editor and browser extensions.

> **Domain placeholder:** these docs use `repomind.dev`. Replace it everywhere once the real domain is bought (ticket RM-0002).

## Files

| File | What's in it | Read it when |
|---|---|---|
| [01-product.md](01-product.md) | Problem, users, every feature, non-goals, metrics | First, always |
| [02-design-system.md](02-design-system.md) | Colors, fonts, spacing, components, map visuals, voice | Before any UI work |
| [03-architecture.md](03-architecture.md) | Monorepo layout, tech stack, where things run, current code → new structure | Before writing code |
| [04-high-level-design.md](04-high-level-design.md) | How each part works, main flows, caching, failure modes | Before starting a stage |
| [05-low-level-design.md](05-low-level-design.md) | Graph format, algorithms, database tables, API, job queue, CLI/MCP/extension specs | While building a ticket |
| [06-engineering-standards.md](06-engineering-standards.md) | Code style, git workflow, testing, performance budgets, Definition of Done | Before your first PR |
| [07-security-and-privacy.md](07-security-and-privacy.md) | Threat model, data we keep, retention, security checklists | When touching auth, webhooks, repo fetching, or rendering |
| [08-operations.md](08-operations.md) | Environments, deploys, monitoring, runbooks, backups, costs, support | Before launch and when something breaks |
| [09-growth-and-launch.md](09-growth-and-launch.md) | Positioning, launch plan, channels, open source, funnel | Before S08 and S11 |
| [10-risks-and-parking-lot.md](10-risks-and-parking-lot.md) | Risks, open questions, and the **parking lot** for new ideas | Every time you have a new idea |
| [11-decisions.md](11-decisions.md) | Decision log: what we chose, why, and what we rejected | Before reopening a settled question |
| [stages/](stages/README.md) | The ticketed plan: 18 stages, every task with an ID | Every working day |

**Reading order by role**

- **Founder or new teammate:** this file → 01 → 03 → stages/README → the current stage file.
- **Frontend work:** 01 (the features you touch) → 02 → 04 §3.5 → 05 §10 → the ticket.
- **Backend work:** 03 → 04 → 05 (database, queue, API, worker) → 07 → the ticket.
- **AI agent:** see [For AI agents](#for-ai-agents) below.

## How we work (so we don't get lost or distracted)

1. **One stage at a time.** Do not start a stage until the previous one meets its exit criteria. A stage file says when tickets may run in parallel.
2. **One ticket in progress per person or agent.** Finish it (or mark it `blocked` with a reason) before taking another.
3. **New idea? Write it in the parking lot, not the code.** [10-risks-and-parking-lot.md](10-risks-and-parking-lot.md) §3. It only enters a stage if the current stage cannot meet its exit criteria without it.
4. **The scope test.** Before adding anything, ask: *does this make the map more accurate, faster, or show up where developers already work?* If not, it goes to the parking lot.
5. **Every ticket points to the doc section it implements.** If the doc is wrong, fix the doc in the same PR.
6. **Decisions are written down once.** Check [11-decisions.md](11-decisions.md) before debating a settled question. Reopen a decision only with new information, and record the new decision.
7. **Measure, then decide.** After launch, the weekly numbers (01 §11) decide what comes next, not the newest idea.
8. **Small, finished pieces beat big, half-done ones.** A ticket bigger than 5 days must be split.

### Weekly review (30 minutes, every Monday)

Copy this into the review section at the bottom of the current stage file:

```markdown
### Week of YYYY-MM-DD
- Shipped: RM-xxxx, RM-xxxx
- In progress: RM-xxxx (what's left)
- Blocked: RM-xxxx (why, what unblocks it)
- Numbers (after launch): map viewers, installs, PR comments, W2 retention, analysis success rate
- Parking lot additions (do not act on them): ...
- Next week (3–5 tickets max): RM-xxxx, ...
```

## Current status

| | |
|---|---|
| Current stage | **S00 · Groundwork** (not started) |
| Next milestone | **M0 · Foundation ready** (end of S01) |
| Public launch | **M3 · v1.0** (end of S11), about 14–18 weeks of focused work after S00 starts |
| Last updated | 2026-11-28 |

Update this table whenever a stage starts or finishes.

## For AI agents

When you are asked to work on a ticket:

1. Read this file, [stages/README.md](stages/README.md), and the stage file that contains the ticket.
2. Read every doc section listed in the ticket's **Refs** line before writing code.
3. Follow [06-engineering-standards.md](06-engineering-standards.md). This project uses **Next.js 16**, whose APIs differ from older versions: read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (see the root `AGENTS.md`).
4. Do only what the ticket says. If you find more work, add it as a new ticket proposal in your PR description or to the parking lot. Do not do it silently.
5. If the ticket is ambiguous or conflicts with the docs, stop and ask rather than guessing.
6. When done: tests pass, the ticket's **Done when** boxes are checked, the stage table shows the new status, and the PR title starts with the ticket ID.

## Glossary

| Term | Meaning |
|---|---|
| **Map** | The interactive picture of a repository's files and their imports. |
| **Graph** | The data behind a map: files (nodes) and imports (edges). Stored in the RepoMind graph format (05 §2). |
| **Node** | One file, one external package, or (in the viewer) one folder group. |
| **Edge** | "File A imports file B." The arrow points from A to B. |
| **Group** | A folder shown as one box until you expand it. |
| **Dependencies / imports** | What a file uses (its outgoing edges). |
| **Dependents / imported by** | What uses a file (its incoming edges). |
| **Fan-in / fan-out** | Number of dependents / number of dependencies. |
| **Hotspot** | A file with unusually high fan-in: many things break if it changes. |
| **Cycle** | Files that import each other in a loop (A → B → A). |
| **Entry point** | A file where execution or routing starts (a Next.js page, a `bin` script, a package's main file). |
| **Orphan** | A source file that nothing imports and that imports nothing. |
| **Barrel** | An `index` file that only re-exports other files. |
| **External package** | Something imported from npm or Node built-ins (`react`, `node:fs`). |
| **Snapshot** | One analysis of one repository at one commit with one engine version. |
| **Ref** | A branch, tag, or commit name (`main`, `v1.2.0`). |
| **SHA** | The 40-character commit id a ref points to. |
| **Engine** | `@repomind/core`, the open-source library that builds graphs. |
| **Engine compat** | A number bumped whenever the engine's output changes. Snapshots are reused only within the same compat number. |
| **Featured repo** | A popular repository we analyze ahead of time so its map is instant. |
| **URL swap** | Replacing `github.com` with `repomind.dev` in a link. |
| **Embed** | An SVG diagram served for READMEs that updates itself. |
| **PR map** | Our pull request comment, check run, and diff page. |
| **Sticky comment** | One PR comment that we edit on every push instead of posting new ones. |
| **Rules file** | `.repomind.yml`, where a repo declares allowed and forbidden dependencies. |
| **Blast radius / impact** | Every file that depends, directly or indirectly, on the files you changed. |
| **Tour** | A saved, shareable walkthrough through a map. |
| **Stage / ticket** | A phase of the plan (S00–S17) / one task in it (RM-0201). |
| **Parking lot** | The list of ideas we deliberately postpone. |

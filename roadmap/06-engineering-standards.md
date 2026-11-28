# 06 · Engineering standards

These replace the old `STANDARDS.md` (removed in RM-0004). They apply to people and AI agents alike.

## 1. Golden rules

1. **One ticket, one PR.** The PR title starts with the ticket id.
2. **Tests prove the "Done when" boxes.** If a box can't be tested automatically, the PR description says how it was checked by hand.
3. **The engine stays pure and deterministic** (03 §2). No network access, no clocks (except `analyzedAt`), no randomness, no dependence on file order.
4. **Never run repository code.** No `npm install`, `eval`, `require()` of repo files, or build scripts in the worker, CLI, or extensions.
5. **Escape everything that came from a repository** (file names, paths, package names) before it goes into HTML, SVG, Markdown, Mermaid, or logs (07 §4.3).
6. **No secrets in code, logs, or analytics.** Env vars only, validated at startup.
7. **Follow the docs, or change the docs.** If you need to do something differently from 05, update 05 in the same PR.
8. **Keep packages inside their boundaries** (03 §4).
9. **Prefer deleting code to adding it.** Remove dead code in the PR that makes it dead.
10. **Leave the build green.** `pnpm check` (lint, typecheck, test, build) passes before you ask for review.

## 2. Repository layout and imports

- The layout is fixed in 03 §3. A new package needs an ADR entry in [11-decisions.md](11-decisions.md).
- Inside an app, use its `@/` alias for its own files. Across packages, use the package name (`@repomind/core`).
- Never import another package's internals (`@repomind/core/src/...`). If you need something, export it.
- Server-only modules start with `import "server-only"`.

## 3. TypeScript

- `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`.
- No `any`. Use `unknown` and narrow it. `@ts-expect-error` only with a comment saying why.
- Exported functions have explicit return types.
- Prefer `interface` for object shapes and `type` for unions. Use `as const` objects instead of `enum`.
- Validate data at the edges (API input, env vars, files, webhooks) with zod, and trust the types inside.
- Use `Result`-style returns (`{ ok: true, value } | { ok: false, error }`) in the engine where failure is normal (resolution); throw only for bugs.

## 4. React and Next.js (Next.js 16)

- **Read `node_modules/next/dist/docs/` before using a Next.js API.** This version differs from older ones. Notably: `proxy.ts` replaces middleware, route `params` are Promises, and caching is Cache Components (`"use cache"`, `cacheLife`, `cacheTag`).
- Server Components by default. Add `"use client"` only for interactivity (the viewer, forms, menus).
- Data fetching happens on the server (Server Components and route handlers). Client fetching is allowed only for:
  - graph artifacts;
  - job polling;
  - user actions, via TanStack Query.
- Route handlers return the API envelope (05 §9.1) through shared helpers `ok()` and `fail(code)`.
- No inline styles except dynamic values (positions on the map). Styles come from Tailwind classes that use the design tokens.
- Components are accessible: semantic elements first, labels for inputs, `aria-*` only when needed.

## 5. Naming

| Thing | Convention | Example |
|---|---|---|
| React component file | `PascalCase.tsx`, one component per file | `DetailsPanel.tsx` |
| Other module | `camelCase.ts` | `resolveWorkspace.ts` |
| Hook | `useSomething.ts` | `useGraphIndex.ts` |
| Test | next to the file, `*.test.ts(x)` | `resolveWorkspace.test.ts` |
| Fixture folder | `test/fixtures/<case-name>/` | `test/fixtures/pnpm-monorepo-dist-main/` |
| Package | `@repomind/<name>` (kebab-case) | `@repomind/storage` |
| DB table and column | `snake_case`, plural tables | `pr_reviews.head_sha` |
| Env var | `UPPER_SNAKE` | `WORKER_CONCURRENCY` |
| Error code | `UPPER_SNAKE` | `REPO_TOO_LARGE` |
| Analytics event | `snake_case`, past tense for facts | `map_viewed` |
| Branch | `rm-<ticket>-<short-name>` | `rm-0206-workspace-resolution` |

## 6. Errors, logging, and API responses

- Use a `RepoMindError` class with `code` (05 §9.4), a safe `message` for users, and an optional `cause`.
- Routes catch errors once (in the shared handler wrapper) and map them to the envelope. An unknown error becomes `INTERNAL` with a request id; details go to Sentry, not to the user.
- **No `console.log`.** Use the logger (`log.info({ jobId }, "message")`). The web logger is a tiny wrapper that prints JSON.
- Log at boundaries (request in/out, job start/finish, external calls), not in loops.

## 7. Configuration

- Each app has `src/env.ts`, a zod schema imported by its entry points, so a bad config fails at startup.
- Every variable is in that app's `.env.example` with a comment. A new variable is documented in 05 §19 in the same PR.
- Public variables (browser) start with `NEXT_PUBLIC_` and never contain secrets.

## 8. Dependencies

- Add a dependency only if it saves real work. Say why in the PR.
- **Licenses:** packages we publish (core, layout, render, cli, mcp) may only depend on MIT, Apache-2.0, BSD, or ISC licensed code. The web app and worker may also use MPL-2.0. Nothing GPL in published packages.
- Check bundle cost for anything shipped to the browser (`pnpm --filter web analyze`). The map route's JS budget is in §10.
- Renovate (or Dependabot) opens grouped weekly updates. Patch and minor updates merge when CI is green; major updates get a ticket.
- The lockfile is always committed. CI installs with `--frozen-lockfile`.

## 9. Testing

| Layer | Tool | What | Where |
|---|---|---|---|
| Unit | Vitest | Pure functions: extraction cases, resolution cases, metrics, diff, rules, aggregation, renderers | Every package |
| Fixture | Vitest + folders on disk | One small project per resolution or framework case, with an expected graph JSON (golden file) | `packages/core/test/fixtures/` |
| Accuracy benchmark | Script (`pnpm bench:accuracy`) | 20 pinned real repos; agreement with the TypeScript compiler oracle (05 §3.6) ≥ 99% | Nightly CI and before every engine release |
| Golden summaries | Vitest | Counts of nodes, edges, cycles, and entry points for the benchmark repos; a change requires an `ENGINE_COMPAT` bump | CI on engine PRs |
| Performance | Script (`pnpm bench:perf`) | Analysis time on 1k, 5k, and 20k-file repos; fails if more than 20% slower than the stored baseline | CI on engine PRs (the small case); nightly (all) |
| Snapshot (visual) | Vitest file snapshots | SVG and Mermaid outputs for fixture graphs | `packages/render` |
| Integration | Vitest + Docker Postgres and MinIO | DB queries, queue concurrency (two claimers never take the same job), storage | `packages/db`, `packages/storage`, `apps/worker` |
| API | Vitest calling route handlers | Envelope, validation, error codes, auth rules | `apps/web` |
| End to end | Playwright | Map loads for a fixture repo, expand, search, focus, share link round trip, analyzing flow (mocked), login redirect | `apps/web/e2e` |
| Accessibility | Playwright + axe | Every page template has no serious violations | `apps/web/e2e` |

Rules:
- Unit tests never touch the network. Integration tests use containers, never shared cloud databases.
- A bug fix starts with a failing test.
- Fixture names describe the case (`tsconfig-paths-extends-chain`, `next-app-router-route-groups`).
- Aim for ≥ 90% line coverage in `packages/core`. Don't chase coverage numbers elsewhere.

## 10. Performance budgets

| What | Budget |
|---|---|
| Engine: 2,000 source files | ≤ 5 s on the worker (2 vCPU) |
| Engine: 10,000 source files | ≤ 15 s |
| Engine: peak memory for 20,000 files | ≤ 1.5 GB |
| Time to map, cached repo | p75 ≤ 2.5 s, p95 ≤ 4 s (mid-range laptop, fast 4G) |
| Interaction feedback (click, hover, expand starts) | ≤ 100 ms |
| Layout of 300 visible nodes (Web Worker) | ≤ 500 ms |
| Map route JavaScript (initial, gzip) | ≤ 250 KB, with the viewer lazy-loaded after the shell |
| Landing page | Lighthouse performance ≥ 95, LCP ≤ 2.0 s |
| `embed.svg` (cached) | ≤ 100 ms server time; ≤ 300 ms uncached for a ready snapshot |
| Webhook response | ≤ 1 s |
| PR comment after push | p90 ≤ 2 minutes for repos up to 5,000 source files |

## 11. Accessibility

WCAG 2.2 AA (details in 02 §14). Every UI ticket's "Done when" includes: keyboard reachable, visible focus, labels, contrast from tokens, reduced motion respected, and axe clean.

## 12. Git workflow

- **Trunk-based.** `main` is always deployable. Branches are short-lived (≤ 3 days).
- **Branch:** `rm-0206-workspace-resolution`.
- **Commit messages:** `RM-0206: Resolve workspace packages to source files`. The first line is ≤ 72 characters and in the imperative mood. The body says why, if it isn't obvious.
- **PR title:** `RM-0206 · Workspace package resolution`. The PR description has the template below. Aim for ≤ 400 changed lines; split bigger work.
- **Squash merge.** Delete the branch after merge.
- `main` is protected: CI must pass, branches must be up to date, and there are no force pushes.

PR template (`.github/pull_request_template.md`, created in RM-0108):

```markdown
## Ticket
RM-XXXX · <title> (link to the stage file)

## What changed
-

## How it was tested
-

## Checklist
- [ ] "Done when" boxes in the ticket are all true
- [ ] Tests added or updated
- [ ] Docs in roadmap/ updated (if behavior or interfaces changed)
- [ ] ENGINE_COMPAT bumped (if engine output changed)
- [ ] New env vars documented (.env.example + 05 §19)
- [ ] Security checklist (07 §9) done, if this touches auth, webhooks, fetching, or rendering
- [ ] Screenshots or recording (UI changes)
```

## 13. Code review checklist

- Does it do what the ticket says, and nothing else?
- Are the edges validated (input, env, files)? Is repo-controlled text escaped?
- Are errors mapped to codes? Are logs useful and free of secrets?
- Is the engine still deterministic? Did its output change, and if so, is `ENGINE_COMPAT` bumped?
- Are there tests for the tricky paths and the failure paths?
- Will it still work with 20,000 files? Look for O(n²) loops, unbounded lists, and missing limits.
- Is the UI accessible and on-token? Does it work in dark mode and on a phone?
- Is anything now dead that should be deleted?

## 14. Definition of Done

A ticket is **done** when all of these are true:

1. Every box in its **Done when** list is checked.
2. Code is merged to `main` with CI green (lint, typecheck, tests, build).
3. Tests cover the new behavior, including at least one failure case.
4. Docs in `roadmap/` match the behavior (05 sections, error codes, env vars).
5. For UI: tested in light and dark themes, on a 400 px-wide screen, by keyboard, and axe is clean.
6. For anything hosted: deployed to preview or production and checked there.
7. The ticket's row in the stage table says `done`.

## 15. Documentation

- `roadmap/` holds product and design truth. `packages/*/README.md` holds usage for that package. Code comments explain **why**, not what.
- Every published package has a README with install, a minimal example, and a link to the docs.
- A significant technical choice gets an entry in [11-decisions.md](11-decisions.md) (context, decision, consequences, alternatives).
- User-facing docs live in `apps/web/content/docs` (MDX) and are written for users, not for us.

## 16. Releases and versions

- **Web and worker:** continuous. Every merge to `main` deploys (08 §3).
- **Published packages:** Changesets. Every PR that changes a published package adds a changeset. A release PR collects them and publishes to npm with provenance through trusted publishing.
- **`ENGINE_COMPAT`:** bumped in the same PR as an output change (05 §3.11). The worker picks it up on deploy; old snapshots are recomputed lazily.
- **Extensions:** versioned with SemVer. Store releases go through a manual approval job (08 §3).

## 17. Rules for AI agents

In addition to everything above:

1. Start by reading the ticket, its **Refs**, and the files you will touch. Do not start from memory of how a library "usually" works; check the installed version's docs (Next.js 16, oxc, MCP SDK).
2. Stay inside the ticket. Write follow-up ideas in the PR description under "Possible follow-ups"; don't implement them.
3. Don't change public interfaces (graph format, API shapes, DB schema, rules file) unless the ticket says so. If it must change, update 05 and explain why in the PR.
4. Don't add dependencies without saying why in the PR.
5. Run `pnpm check` before saying you're done, and paste the summary into the PR.
6. If something in the docs is unclear or contradictory, stop and ask.

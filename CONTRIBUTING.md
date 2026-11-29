# Contributing to RepoMind

> Draft. Published when the repository is open-sourced (RM-1101).

## Setup

```sh
corepack enable          # pnpm 10, pinned in package.json
pnpm install
pnpm check               # lint, typecheck, test, build — must be green
```

Node.js 22 is required (`.nvmrc`).

## How work is organized

Work is planned as **stages** (S00–S17) made of **tickets** with ids like `RM-0206`. Each ticket has a _Why_, a _Do_ list, and _Done when_ boxes.

1. Pick the lowest-numbered `todo` ticket in the current stage whose dependencies are done.
2. Do only what the ticket says. New ideas go to the parking lot (or a "Possible follow-ups" section in your PR), not into the code.
3. A ticket is done when every _Done when_ box is checked, CI is green, and tests include a failure case.

## Branches, commits, and pull requests

- **Branch:** `rm-<ticket>-<short-name>`, e.g. `rm-0206-workspace-resolution`. Short-lived (≤ 3 days).
- **Commits:** `RM-0206: Resolve workspace packages to source files` — imperative mood, first line ≤ 72 characters; the body says _why_ when it isn't obvious.
- **PR title:** `RM-0206 · Workspace package resolution`. Fill in the PR template. Aim for ≤ 400 changed lines.
- **Merging:** squash merge once CI is green and the review is done. `main` is protected.

## Code rules (short version)

- TypeScript strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), no `any`.
- The engine is pure and deterministic: no network, no clocks (except `analyzedAt`), no randomness, no dependence on file order. If engine output changes, bump `ENGINE_COMPAT` in the same PR.
- Never run repository code (no `npm install`, `eval`, or `require()` of repo files).
- Escape everything that came from a repository before putting it in HTML, SVG, Markdown, or logs.
- No `console.log` in app code — use the logger. No secrets in code, logs, or analytics.
- Respect package boundaries (ESLint enforces them).
- A changed published package needs a changeset (`pnpm changeset`).

## Tests

- Vitest for unit, fixture, and integration tests; Playwright for end-to-end.
- A bug fix starts with a failing test.
- Engine fixtures live in `packages/core/test/fixtures/<case-name>/` with golden graphs in `packages/core/test/golden/`. Update goldens with `pnpm --filter @repomind/core test -- -u` and review the diff.

## Security

Report vulnerabilities privately through GitHub security advisories, never in a public issue.

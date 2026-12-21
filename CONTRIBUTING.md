# Contributing to RepoMind

Thanks for helping. Wrong edges, bug reports, docs fixes and code are all useful.

## Set up

You need Node.js 22.5 or later and pnpm 10, which Corepack installs for you.

```sh
corepack enable
pnpm install
pnpm check               # lint, typecheck, test, build: must pass before a pull request
```

You don't need a database, Docker or any credentials for the engine, the CLI or the local map. The [README](README.md#develop) explains how to run the website.

## What to work on

- **Small, ready tasks:** [docs/good-first-issues.md](docs/good-first-issues.md).
- **A wrong or missing edge:** open an accuracy issue with the repository, the file and the import. A failing fixture is even better.
- **A new feature:** open an issue first. We ask one question of every idea: does it make the graph more accurate, faster, or show up where developers already work?

Comment on an issue before you start so two people don't do the same work.

## Pull requests

- Keep each one to a single change. Under 400 changed lines is easiest to review.
- Use an imperative title: "Resolve `typesVersions` in workspace packages".
- Say why the change is needed and how you tested it.
- A bug fix starts with a test that fails without it.
- Run `pnpm changeset` when you change a published package (`repomind`, `@repomind/core`, `@repomind/layout`, `@repomind/render`).

We squash-merge once CI passes and the review is done.

## Code rules

- TypeScript is strict. No `any`.
- The engine (`packages/core`) is pure and deterministic: no network, no randomness, no clock except `analyzedAt`, and no dependence on file order. When its output changes, bump `ENGINE_COMPAT` in the same pull request.
- Never run code from an analyzed repository: no `npm install`, `eval` or `require()` of its files. Config files are parsed, not executed.
- Escape everything that came from a repository before it goes into HTML, SVG, Markdown or a log. File names can contain anything.
- Nothing imports from `apps/*`, and browser packages never import server-only ones. ESLint checks this.
- No secrets in code, logs or analytics.

## Tests

- Unit and fixture tests use Vitest. Browser tests use Playwright.
- Engine fixtures are small repositories in `packages/core/test/fixtures/<name>/`, with the expected graph in `packages/core/test/golden/`. Update the expected graphs with `pnpm --filter @repomind/core test -- -u`, and read the diff: every changed line should be one you meant to change.
- `pnpm bench:accuracy` compares the engine with the TypeScript compiler on 20 repositories. Run it when you change how imports are resolved. It downloads those repositories.

## Licensing

By contributing, you agree that your work is released under the license of the folder it's in: AGPL-3.0 for `apps/web` and `apps/worker`, MIT for everything else.

## Conduct and security

Everyone follows the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities [privately](SECURITY.md), never in a public issue.

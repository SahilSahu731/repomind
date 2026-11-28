# S01 · Monorepo

> **Goal:** the new `apps/` + `packages/` structure installs, builds, tests, lints, and deploys, with CI enforcing it.
> **Estimate:** 1 week · **Depends on:** S00 · **Milestone:** M0 · **Status:** not started

## Why this stage matters

Every later stage adds code to a specific package. If the structure, boundaries, and CI are not solid now, the rest of the plan turns into one big tangled app again.

## Exit criteria

- [ ] From a fresh clone: `corepack enable && pnpm install && pnpm check` is green (`check` = lint, typecheck, test, build through Turborepo)
- [ ] The web app runs from `apps/web` locally and deploys on Vercel previews and production
- [ ] The extension builds from `apps/extension`
- [ ] All packages in 03 §3 needed before S13 exist with a smoke test (core, layout, render, viewer, ui, db, storage, github, config) and `apps/worker` starts
- [ ] CI is required on `main`; boundary lint rules (03 §4) fail a PR that breaks them

## Out of scope

- Any engine logic (S02), any new database schema (S04)
- `packages/cli`, `packages/mcp`, `apps/vscode` (created in S13 and S14)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0101 | Workspace tooling: pnpm + Turborepo | chore | M | RM-0003, RM-0004 | todo |
| RM-0102 | Shared configs package | chore | S | RM-0101 | todo |
| RM-0103 | Move the web app to `apps/web` | chore | M | RM-0102 | todo |
| RM-0104 | Move the extension to `apps/extension` | chore | S | RM-0102 | todo |
| RM-0105 | Scaffold packages and the worker app | chore | M | RM-0102 | todo |
| RM-0106 | Library builds and Changesets | chore | S | RM-0105 | todo |
| RM-0107 | Testing setup: Vitest + Playwright | chore | M | RM-0103, RM-0105 | todo |
| RM-0108 | CI, templates, and repository security settings | chore | M | RM-0107 | todo |
| RM-0109 | Package boundary rules | chore | S | RM-0105 | todo |
| RM-0110 | Developer docs: README and CONTRIBUTING draft | docs | S | RM-0108 | todo |

RM-0103, RM-0104, and RM-0105 can run in parallel after RM-0102.

---

### RM-0101 · Workspace tooling: pnpm + Turborepo
**Why:** one install and one set of commands for every app and package, with cached builds.
**Do:**
- [ ] `corepack enable`. Add `"packageManager": "pnpm@10.x"` and `"engines": { "node": ">=22" }` to the root `package.json`. Add `.nvmrc` (`22`).
- [ ] Run `pnpm import` to turn `package-lock.json` into `pnpm-lock.yaml` with the same versions, then delete both `package-lock.json` files.
- [ ] Add `pnpm-workspace.yaml` (`apps/*`, `packages/*`).
- [ ] Add `turbo.json` with tasks:
  - `build` with outputs `dist/**` and `.next/**` (excluding `.next/cache/**`);
  - `dev` (persistent, not cached);
  - `lint`, `typecheck`, `test`, `e2e`.
- [ ] Root scripts call `turbo run <task>`. Add `format` (Prettier) and `check` (`turbo run lint typecheck test build`), the one command to run before every PR.
**Done when:**
- [ ] `pnpm install` works on a fresh clone
- [ ] `pnpm build` runs through Turborepo, and a second run is fully cached
**Refs:** 03 §3 · ADR-002

### RM-0102 · Shared configs package
**Why:** strict TypeScript and the same lint rules everywhere, defined once.
**Do:**
- [ ] Create `packages/config` with:
  - `tsconfig/base.json` (flags from 06 §3), `node.json`, `next.json`, `library.json`;
  - `eslint/` flat-config presets: `base`, `react`, `next`, `node`;
  - `prettier.config.mjs`.
- [ ] Document how to extend each in the package README.
**Done when:**
- [ ] At least one app extends the presets and passes lint and typecheck
**Refs:** 06 §3 · 06 §8

### RM-0103 · Move the web app to `apps/web`
**Why:** the web app becomes one app among several.
**Do:**
- [ ] `git mv` into `apps/web`: `src/`, `public/`, `next.config.ts`, `postcss.config.mjs`, `next-env.d.ts`, the ESLint config, and Sentry files. Create `apps/web/package.json` with its dependencies.
- [ ] Read `node_modules/next/dist/docs/` on monorepos, `transpilePackages`, and `turbopack.root`. Configure them so internal packages compile.
- [ ] Fix the `@/` alias and the env loading (`.env.local` lives in `apps/web`).
- [ ] Vercel: set the root directory to `apps/web` and use pnpm. Check that preview and production deploy.
**Done when:**
- [ ] `pnpm --filter web dev` and `pnpm --filter web build` work
- [ ] A Vercel preview deployment is green
- [ ] No app code is left at the repo root
**Refs:** 03 §3 · 03 §10

### RM-0104 · Move the extension to `apps/extension`
**Why:** same structure for every deployable. The rebuild comes later (S14).
**Do:**
- [ ] `git mv extension apps/extension`. Rename the package to `@repomind/extension` and use workspace dependencies.
- [ ] If it calls APIs deleted in RM-0003, disable those parts so it still builds.
**Done when:**
- [ ] `pnpm --filter @repomind/extension build` passes in CI
**Refs:** 03 §10

### RM-0105 · Scaffold packages and the worker app
**Why:** every later ticket has a home to put code in.
**Do:**
- [ ] Create `packages/{core,layout,render,viewer,ui,db,storage,github}`. Each gets a `package.json` with an `exports` map, a `tsconfig` that extends the config package, `src/index.ts`, a README stub, and one smoke test.
- [ ] Add `import "server-only"` to the entry points of `db` and `storage`. Add a server-only `@repomind/github/server` subpath.
- [ ] Move `src/lib/github/repositoryUrl.ts` and its test into `packages/github` and use it from the web app.
- [ ] Create `apps/worker`: TypeScript, `tsx watch` for dev, a build to `dist/`, `src/env.ts` (zod), a pino logger, and a `main.ts` that logs "worker started" and exits cleanly on SIGTERM.
**Done when:**
- [ ] `pnpm check` is green across the workspace
- [ ] The web app imports `@repomind/github` in a page
**Refs:** 03 §3.1

### RM-0106 · Library builds and Changesets
**Why:** published packages need real `dist/` builds and versioning from day one.
**Do:**
- [ ] Add `tsup` builds (ESM + `.d.ts`) for `core`, `layout`, and `render`. Internal packages export TypeScript source.
- [ ] Initialize Changesets. Mark internal packages and apps as private and ignored.
- [ ] Run a dry-run `pnpm changeset version` locally.
**Done when:**
- [ ] `pnpm --filter @repomind/core build` produces `dist/index.js` and `index.d.ts`
- [ ] A changeset PR flow works locally (no publishing yet)
**Refs:** 03 §3.1 · 06 §16

### RM-0107 · Testing setup: Vitest + Playwright
**Why:** one test runner for every package, and browser tests for the web.
**Do:**
- [ ] A Vitest workspace with one project per package, plus coverage (v8).
- [ ] Migrate the tests worth keeping from `node:test` to Vitest (auth callback, env, repository URL, GitHub identity).
- [ ] Add Playwright in `apps/web/e2e`: one smoke test (home returns 200 and renders) and an axe helper.
**Done when:**
- [ ] `pnpm test` runs all Vitest projects
- [ ] `pnpm --filter web e2e` passes locally
**Refs:** 06 §9 · ADR-011

### RM-0108 · CI, templates, and repository security settings
**Why:** `main` must stay green, and the repo should be safe before it goes public.
**Do:**
- [ ] GitHub Actions `ci.yml`:
  - pnpm setup with store cache and Turborepo cache;
  - jobs for lint, typecheck, test, build, and e2e (Playwright with browser cache);
  - `concurrency` to cancel old runs;
  - minimal `permissions`.
- [ ] Branch protection on `main`: required checks, up-to-date branches, no force push.
- [ ] Renovate config: weekly, grouped, auto-merge patches when green.
- [ ] Turn on secret scanning, push protection, and private vulnerability reporting.
- [ ] Add the `.github/pull_request_template.md` from 06 §12, plus issue forms: bug, wrong edge (accuracy), feature idea (points to the parking lot).
**Done when:**
- [ ] A test PR shows all checks; merging is blocked until they pass
- [ ] The templates appear when you open a PR or issue
**Refs:** 06 §12 · 07 T17–T18

### RM-0109 · Package boundary rules
**Why:** stop the architecture from rotting (03 §4).
**Do:**
- [ ] Use ESLint `no-restricted-imports` in each package preset to block:
  - imports from `apps/*`;
  - deep imports into `@repomind/*/src`;
  - `db`, `storage`, or `github/server` from browser packages (`core`, `layout`, `render`, `ui`, `viewer`).
- [ ] Add a test fixture file that violates a rule and confirm lint fails (then remove it).
**Done when:**
- [ ] A PR that imports `@repomind/db` from `packages/core` fails lint
**Refs:** 03 §4

### RM-0110 · Developer docs: README and CONTRIBUTING draft
**Why:** a new person (or agent) should get running in five minutes.
**Do:**
- [ ] Root `README.md`: what RepoMind is (one paragraph), a structure overview, prerequisites (Node 22, pnpm via corepack, Docker for S04 and later), common commands, and links to `roadmap/`.
- [ ] `CONTRIBUTING.md` draft: setup, the branch, commit, and PR rules (06 §12), and how tickets work. It is published in RM-1101.
**Done when:**
- [ ] Someone else, or a fresh agent, follows the README from a clean clone to a running web app without help
**Refs:** 06 §12 · 09 §8

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

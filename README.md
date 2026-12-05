# RepoMind

Swap `github.com` for RepoMind in any repository URL and get an interactive map of how its files depend on each other. The map is **computed from the real import statements, not guessed by AI**, so it is exact, repeatable, and cheap to run. The same engine will post an architecture summary on every pull request, keep a diagram in your README up to date, and run locally through a CLI, an MCP server, and editor extensions.

> Status: being rebuilt. The engine (`@repomind/core`) works today; the hosted map arrives in later stages.

## Repository structure

```
apps/
  web/          Next.js 16 app: pages, /api, webhooks, embeds (Vercel)
  worker/       Node service: claims jobs, fetches repos, runs the engine (Docker)
  extension/    Browser extension (MV3, Vite + crxjs)
packages/
  core/         @repomind/core — the engine: discover, parse, resolve, graph, queries (MIT)
  layout/       @repomind/layout — folder aggregation + ELK layout (MIT)
  render/       @repomind/render — SVG, Mermaid, DOT, PNG, badges (MIT)
  viewer/       React map component (internal)
  ui/           Design tokens + React primitives (internal)
  db/           Postgres schema, queries, job queue (internal, server-only)
  storage/      Artifact storage on R2 (internal, server-only)
  github/       GitHub URL parsing; App auth under /server (internal)
  config/       Shared tsconfig, ESLint, Prettier
supabase/       Legacy database schema (sign-in only, until S07)
scripts/        One-off scripts
```

Package boundaries are enforced by ESLint: nothing imports from `apps/*`, browser packages never import server-only ones, and `@repomind/core` has no internal dependencies.

## Prerequisites

- Node.js 22 (`.nvmrc`)
- pnpm 10 via Corepack: `corepack enable`
- Docker (from S04, for local Postgres)

## Getting started

```sh
corepack enable
pnpm install
cp apps/web/.env.example apps/web/.env.local   # fill in GitHub OAuth credentials
pnpm dev:app                                    # web on http://localhost:3000 + the worker
```

Maps are built by the worker, so run it alongside the web app: with only the web app running, a
new map waits in the queue forever. Copy `apps/worker/.env.example` to `apps/worker/.env.local`
and set `DATABASE_DIRECT_URL`. For storage, either start MinIO (`docker compose -f
docker-compose.dev.yml up -d`) or, without Docker, set the same absolute `ARTIFACT_STORE_DIR`
(for example `$PWD/.artifacts`) in both `apps/web/.env.local` and `apps/worker/.env.local`;
graphs are then kept on disk and served by the web app (development only).

## Common commands

| Command                                  | What it does                                                      |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `pnpm check`                             | Lint, typecheck, test, and build everything (run before every PR) |
| `pnpm dev`                               | Run every app in dev mode                                         |
| `pnpm dev:app`                           | Run the web app and the worker (what you need to map repos)       |
| `pnpm --filter web dev`                  | Run only the web app                                              |
| `pnpm --filter @repomind/worker dev`     | Run the worker                                                    |
| `pnpm test`                              | All Vitest projects                                               |
| `pnpm --filter web e2e`                  | Playwright end-to-end tests                                       |
| `pnpm analyze <path>`                    | Analyze a local folder and write `graph.json`                     |
| `pnpm analyze --github owner/repo[@ref]` | Analyze a public GitHub repository                                |
| `pnpm bench:accuracy`                    | 20-repo accuracy benchmark against the TypeScript compiler        |
| `pnpm bench:perf`                        | Engine performance benchmark                                      |
| `pnpm changeset`                         | Record a change to a published package                            |
| `pnpm format`                            | Prettier                                                          |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Engineering standards and the product plan live in the maintainers' `roadmap/` folder (engineering standards: `roadmap/06-engineering-standards.md`).

## License

Published packages (`@repomind/core`, `@repomind/layout`, `@repomind/render`) are MIT. Licensing for the apps is decided before open-sourcing.

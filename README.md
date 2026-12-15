# RepoMind

The exact import graph of your JavaScript or TypeScript repository, for your AI coding agent and for you.

RepoMind parses the real import statements. No AI guesses anything, so the same code always gives the same graph. On a benchmark of 20 open-source repositories it agrees with the TypeScript compiler on 99.95% of imports (`pnpm bench:accuracy` reproduces it).

## Try it

You need Node.js 22.5 or later. Run this inside any repository:

```sh
npx repomind
```

It opens a map of the repository in your browser and keeps it current while you edit. Everything runs on your machine: no account, no network calls, no telemetry.

## Give it to your coding agent

```sh
npx repomind init
```

This sets up the MCP server for Claude Code, Cursor and VS Code. Your agent can then:

- ask what depends on a file **before** it changes it;
- look for an existing function before it writes another copy;
- check what it changed before it finishes: new import cycles, broken imports, imports against the layering, copied functions and unused new files, each with how to fix it.

Add `--hooks` and Claude Code gets those problems back right after the edit that caused them. `npx repomind live` shows you the same session as it happens.

## Check pull requests

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: SahilSahu731/repomind/action@main
```

The check fails when a branch adds an import cycle or a broken import, and marks the line. See [action/README.md](action/README.md).

## More commands

```sh
npx repomind diff main                      # what changed structurally since main
npx repomind diff main --format markdown    # the same with a Mermaid diagram, for a pull request
npx repomind export --out map.svg           # or .png, .mmd, .dot, .json
npx repomind dupes                          # near-copies of the same function
npx repomind --help
```

The [CLI README](packages/cli/README.md) covers every command. To use the engine in your own tool, see [@repomind/core](packages/core/README.md).

## What it can't do

- It reads JavaScript and TypeScript, including JSX. It does not parse other languages, nor imports inside `.vue` and `.svelte` files.
- It follows imports. Wiring that isn't an import, such as dependency injection by string or a computed `import(name)`, is reported as something it can't follow.
- We haven't published results on how much it helps agents. The [benchmark](packages/agent-bench/README.md) that measures this is in the repository, so you can run it yourself.

## How this repository is organized

```
packages/
  cli/          repomind: the command line, MCP server and local map (published)
  core/         @repomind/core: discover, parse, resolve, graph, queries (published)
  layout/       @repomind/layout: folder aggregation and ELK layout (published)
  render/       @repomind/render: SVG, Mermaid, DOT, PNG, badges (published)
  live/         File watching, sessions, the MCP tools and the local server
  app/          The local map that the CLI serves (Vite)
  viewer/       The React map component
  ui/           Design tokens and React primitives
  agent-bench/  Benchmark: coding agents with and without RepoMind
  db/ storage/ github/   Server-only parts of the website
  config/       Shared tsconfig, ESLint and Prettier settings
apps/
  web/          The website (Next.js): maps of public GitHub repositories
  worker/       Fetches repositories and runs the engine for the website
  extension/    Browser extension
action/         GitHub Action for pull requests
```

ESLint enforces the boundaries: nothing imports from `apps/*`, browser packages never import server-only ones, and `@repomind/core` depends on no other package here.

## Develop

Node.js 22 (`.nvmrc`) and pnpm 10 through Corepack:

```sh
corepack enable
pnpm install
pnpm check            # lint, typecheck, test and build everything
```

To work on the CLI, run `pnpm turbo run build --filter=repomind`, then `node packages/cli/dist/cli.js`.

To run the website:

```sh
cp apps/web/.env.example apps/web/.env.local   # fill in GitHub OAuth credentials
pnpm dev:app                                    # http://localhost:3000 and the worker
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
| `pnpm --filter web e2e`                  | Playwright end-to-end tests of the website                        |
| `pnpm --filter repomind e2e`             | Browser tests of the local map (build the CLI first)              |
| `pnpm analyze <path>`                    | Analyze a local folder and write `graph.json`                     |
| `pnpm analyze --github owner/repo[@ref]` | Analyze a public GitHub repository                                |
| `pnpm bench:accuracy`                    | 20-repo accuracy benchmark against the TypeScript compiler        |
| `pnpm bench:perf`                        | Engine performance benchmark                                      |
| `pnpm changeset`                         | Record a change to a published package                            |
| `pnpm format`                            | Prettier                                                          |

## Contributing

Bug reports, wrong edges and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); [docs/good-first-issues](docs/good-first-issues/README.md) has ten small tasks with clear steps. Report security problems [privately](SECURITY.md).

## License

Everything is [MIT](LICENSE), except the website and its worker (`apps/web`, `apps/worker`), which are [AGPL-3.0](apps/web/LICENSE). You can use the CLI, the MCP server and the packages anywhere. If you run a modified copy of the website for others, you must share its source.

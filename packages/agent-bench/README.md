# Agent benchmark

Measures what RepoMind does for a coding agent. The same agent and model does the same tasks on fresh copies of real repositories, in up to three setups:

| Arm              | Setup                                                                 |
| ---------------- | --------------------------------------------------------------------- |
| `baseline`       | The agent alone                                                       |
| `repomind`       | Plus what `repomind init` adds: the MCP server and agent instructions |
| `repomind-hooks` | Plus what `repomind hooks install` adds                               |

**There are no published results yet.** Until there are, we don't claim that RepoMind makes agents faster, cheaper or more accurate.

## The tasks

Twenty tasks on five MIT-licensed TypeScript repositories, each pinned to one commit: [hono](https://github.com/honojs/hono), [h3](https://github.com/unjs/h3), [zustand](https://github.com/pmndrs/zustand), [remeda](https://github.com/remeda/remeda) and [unstorage](https://github.com/unjs/unstorage). There are 12 bug fixes, 4 features and 4 refactors. Fifteen come from real upstream commits, linked in each `task.json`; we wrote the other five.

A task passes when a hidden check passes after the agent stops. The check files are copied in only then. Git history is replaced with a single commit, so the agent can't find the upstream fix in it.

`validate` proves each task is fair: the check must fail on the untouched repository, and pass, with the build intact, once the reference solution is applied. It uses no agent and costs nothing:

```sh
pnpm turbo run build --filter=repomind
pnpm --filter @repomind/agent-bench bench validate
```

The first run downloads and installs the five repositories, about 3 GB.

## Run it

> **Use a container or a throwaway machine.** The agent runs with `--permission-mode bypassPermissions`, so it can run any command as you. The checks also run the test suites of third-party repositories.

This spends real money on the API: 20 tasks × 2 arms × 3 repetitions is 120 agent runs. `--budget-usd` limits each run (3 by default), so that example can cost at most $360. Start with one task to see a realistic cost:

```sh
pnpm --filter @repomind/agent-bench bench run --model <model-id> --tasks zustand-devtools-cleanup --reps 1
```

Then run the full set:

```sh
pnpm --filter @repomind/agent-bench bench run --model <model-id> --arms baseline,repomind,repomind-hooks
```

You need Claude Code installed and signed in. An interrupted run continues where it stopped when you repeat the command with the same `--out` folder. `bench --help` lists every option.

## Results

Each run keeps its transcript, diff, check output and `result.json` in `results/<date>-<model>/`. `report.md` is computed from those files alone, so `bench report <folder>` always gives the same report. It compares tasks passed, broken builds, tokens, cost, time, and files opened and searches, and it lists every task where RepoMind did worse.

Publish all of it, including the bad runs.

## What it can't tell you

- Five small to medium TypeScript libraries. Large applications and monorepos may behave differently.
- The models may have seen these repositories, and perhaps the fixes, in training. That affects every arm, but it makes tasks easier than they would be in your code.
- Three repetitions per task are few. Treat a small difference as no difference.
- One agent, Claude Code. Others use MCP tools differently.
- We make RepoMind and chose the tasks. That's why the tasks, the checks and the raw results are all here to inspect.

## Sources

The patches and tests in `tasks/` come from the repositories above, whose authors hold the copyright and license them under MIT. Each `task.json` with a `source` links to the commit it's from.

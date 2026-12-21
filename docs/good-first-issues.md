# Good first issues

Ten small tasks. Each names the file to change and what done looks like. None needs a database or credentials.

The engine tasks (1 to 8) all change what the engine outputs, so each needs a fixture in `packages/core/test/fixtures/`, an updated golden graph, and a bump of `ENGINE_COMPAT` in `packages/core/src/version.ts`.

## 1. NestJS projects are labelled `core`

`FRAMEWORKS` in `packages/core/src/project/context.ts` maps `@nestjs/core` to the id `core`. It should be `nestjs`.

**Done when:** a project that depends on `@nestjs/core` reports the framework `nestjs`, with a test.

## 2. Detect SvelteKit and its entry points

SvelteKit isn't detected, so its routes show up as files nobody imports. Detect `@sveltejs/kit` and mark `src/routes/**/+{page,layout,server}*.{ts,js}` and `src/hooks.{client,server}.ts` as entry points in `packages/core/src/algorithms/entryPoints.ts`.

**Done when:** a small SvelteKit fixture lists its route files as entry points.

## 3. Detect Nuxt and its entry points

Detect `nuxt`, and mark `server/{api,routes,middleware,plugins}/**` and `plugins/**` as entry points.

**Done when:** a small Nuxt fixture lists them. `.vue` pages are out of scope.

## 4. Entry points from Wrangler config

A Cloudflare Worker names its entry file in `wrangler.toml`, `wrangler.json` or `wrangler.jsonc` as `main`. Support the two JSON forms first; the repository already has a JSONC parser (`packages/core/src/project/jsonc.ts`).

**Done when:** the `main` file of a fixture is an entry point.

## 5. Entry points from `package.json` scripts

Files started by a script, such as `"start": "node src/server.js"` or `"dev": "tsx watch src/index.ts"`, are entry points. Recognize `node`, `tsx`, `ts-node` and `bun` followed by flags and one file inside the package. Never run the script.

**Done when:** a fixture's script files are entry points, and a script naming a missing file is ignored.

## 6. Wildcard `exports` as entry points

`exportTargets` in `entryPoints.ts` skips every `exports` target that contains `*`. Expand a pattern such as `"./drivers/*": "./src/drivers/*.ts"` to the files that match.

**Done when:** each matching file in a fixture is an entry point, and the order is the same on every run.

## 7. Support `typesVersions`

Workspace packages can map type paths with `typesVersions`. The resolver ignores it ([known differences](../packages/core/docs/resolution.md#known-accepted-differences-from-tsresolvemodulename)). Use the `*` range only.

**Done when:** a fixture import that needs `typesVersions` resolves to the same file as in TypeScript.

## 8. Support `moduleSuffixes`

React Native projects set `moduleSuffixes` in `tsconfig.json`, for example `[".ios", ".native", ""]`. Try each suffix in order when looking up a file.

**Done when:** `./Button` resolves to `Button.ios.tsx` in a fixture that sets it.

## 9. Shell completions

Add `repomind completion bash|zsh|fish`, which prints a completion script for the commands and their options. Start from the command list in `packages/cli/src/cli.ts`.

**Done when:** the three scripts load without errors, and a test checks that every command is in them.

## 10. Keyboard help in the map

The map has keyboard shortcuts, but nothing lists them. Open a small dialog with `?`, reachable from the toolbar too, in `packages/viewer/src/`.

**Done when:** it opens and closes by keyboard, returns focus to where it was, and passes the accessibility checks in the browser tests.

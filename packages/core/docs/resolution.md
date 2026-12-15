# Resolution rules and known differences

How `@repomind/core` turns an import specifier into a file or package, and where it intentionally differs from the TypeScript compiler.

## Parser

`oxc-parser` **0.160.0** (pinned). Fields used:

- `module.staticImports[].moduleRequest.{value,start}` and `entries[].isType` — an import is type-only when it has entries and all are `isType` (this covers both `import type {…}` and `import { type … }`). No entries means a side-effect import.
- `module.staticExports[].entries[].moduleRequest` and `isType` — re-exports.
- `module.dynamicImports[].moduleRequest.{start,end}` — the span **includes the quotes**; we accept a plain string or a template literal without expressions.
- AST walk (only when the text contains `require`, `import(`, or `import.meta`): `CallExpression` for `require`, `require.resolve`, `require.context`, `import.meta.glob`; `TSImportType` for `import("./x").T` types; `TSImportEqualsDeclaration` for `import x = require()`.
- `comments` for `/// <reference path>`.
- Parse errors: the module record keeps what was parsed before the first error; `program.body` is empty, so AST-only forms are lost for that file. The file gets `PARSE_ERROR`.
- `.js`, `.mjs`, `.cjs`, and `.jsx` are parsed with `lang: "jsx"`; `sourceType` is `unambiguous`.
- Offsets are UTF-16 code units (safe to slice JS strings).

## Resolver

We resolve over the in-memory file table instead of calling `oxc-resolver`. The RM-0005 spike showed `oxc-resolver` fails _every_ lookup in a folder whose tsconfig `extends` an npm package that isn't installed (common in tarballs: `@tsconfig/*`, `astro/tsconfigs/*`). Our own loader records `TSCONFIG_EXTENDS_MISSING` and continues.

Order (05 §3.6):

1. `node:*` and Node built-ins (fixed list, independent of the running Node version) → `builtin`, named `node:<module>`.
2. `http:`, `https:`, `data:`, `npm:`, `jsr:` → `url`.
3. Relative (`./`, `../`) → file. Root-absolute `/x` is relative to the importing file's workspace (or the repo root).
4. `#subpath` → nearest `package.json` `imports`.
5. Nearest tsconfig `paths` (exact keys first, then longest prefix; every target tried in order), then `baseUrl`.
6. `.repomind.yml` `analysis.aliases` (longest key first).
7. Workspace packages (and a package importing itself by name): `exports` (the nearest tsconfig's `customConditions` first, then `source`, `development`, `import`, `require`, `types`, `default`, then `node`, `module`, `browser`), else `source`, `module`, `main`, `types`, `typings`; built paths are mapped back: `dist|build|lib|out|esm|cjs/` → `src/` (root-level output → `src/`), `.js/.d.ts` → `.ts/.tsx`. An entry declared in a build folder that isn't in the repository, with no source file of that name (`dist/graph.js` built from `src/browser.ts`), is `BUILT_WORKSPACE_ENTRY`: not followed, and not called broken.
8. Anything else with a valid npm name → `npm` package. `@/x`, `~/x`, `$x` without a matching alias → `UNRESOLVED_ALIAS`.

File lookup: exact file; `.js` → `.ts`, `.tsx`, `.d.ts`, `.js`, `.jsx` (and `.mjs`/`.cjs`/`.jsx` equivalents); then extensions `.ts .tsx .mts .cts .d.ts .js .jsx .mjs .cjs .json`; then a directory's `package.json` entry, then `index.*`.

### Nearest tsconfig

The closest `tsconfig.json` (then `jsconfig.json`) whose `include`/`files` cover the file. Solution-style configs (`"files": []` with `references`, as Vite generates) are followed into the referenced config that covers the file. If nothing covers the file, the nearest config is used anyway.

## Known, accepted differences from `ts.resolveModuleName`

| Case                                                              | RepoMind                                       | TypeScript                                  | Why                                                                                              |
| ----------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| CSS, SVG, images, Markdown imports                                | resolved to an `asset` node                    | not resolved                                | The map should show them. Not counted in the benchmark.                                          |
| Targets inside `dist/`, `build/`, `node_modules/`, …              | never                                          | may resolve into committed build output     | We map to source; build folders are always ignored. Not counted.                                 |
| Workspace package whose `main`/`exports` point at missing `dist/` | mapped to `src/`                               | unresolved                                  | Tarballs have no build output. Not counted (oracle can't resolve).                               |
| tsconfig `extends` an npm package that isn't in the repo          | that parent is skipped, rest of the chain used | parent ignored with an error                | Same effective result for `paths`/`baseUrl` defined in the repo.                                 |
| `rootDirs`, `typesVersions`, `moduleSuffixes`                     | not supported                                  | supported                                   | Rare in application code; tracked as possible follow-ups. (`customConditions` **is** supported.) |
| Symlinked files                                                   | never followed                                 | followed                                    | Security (07 T3). Counted separately in the benchmark (`symlinks`), not compared.                |
| `.gitignore` in hosted analysis                                   | not applied                                    | n/a                                         | Tarballs contain only tracked files; tracked files may match ignore patterns.                    |
| Export condition order                                            | fixed priority (`source` first)                | object key order with the active conditions | Prefers source files, deterministic.                                                             |
| `package.json` in a plain folder                                  | `exports`/`main` checked before `index.*`      | same for Node; TS checks `types` first      | —                                                                                                |

The benchmark report lists every remaining disagreement (`bench/reports/accuracy.json`).

## Benchmark result (2026-12-15, engine compat 3)

20 pinned repositories, 224,348 compared imports: **99.95% agreement** (224,229). Per repository: 100% on 17 of 20; vitest 99.86%, shadcn-ui/ui 99.98%, vercel/next.js 99.38% (declaration-file preference above). Every repository produced byte-identical graphs at concurrency 1 and 4.

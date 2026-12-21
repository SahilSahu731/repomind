# @repomind/config

Shared configuration for every app and package in the monorepo.

## TypeScript

| Preset                                   | For                                                                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@repomind/config/tsconfig/base.json`    | Strict flags from the engineering standards (§3): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax` |
| `@repomind/config/tsconfig/library.json` | Packages (adds declarations)                                                                                                                                       |
| `@repomind/config/tsconfig/node.json`    | Node services (NodeNext, node types)                                                                                                                               |
| `@repomind/config/tsconfig/next.json`    | The Next.js app (DOM, JSX, Next plugin)                                                                                                                            |

```json
{ "extends": "@repomind/config/tsconfig/library.json", "include": ["src"] }
```

## ESLint (flat config)

| Preset                               | For                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------- |
| `@repomind/config/eslint/base`       | TypeScript rules shared everywhere                                        |
| `@repomind/config/eslint/node`       | Node services and server-only packages                                    |
| `@repomind/config/eslint/react`      | Browser React packages (`ui`, `viewer`)                                   |
| `@repomind/config/eslint/next`       | Additions for `apps/web` on top of `eslint-config-next`                   |
| `@repomind/config/eslint/boundaries` | Package boundary rules (`corePackage`, `browserPackage`, `serverPackage`) |

```js
// packages/layout/eslint.config.mjs
import base from "@repomind/config/eslint/base";
import { browserPackage } from "@repomind/config/eslint/boundaries";

export default [...base, ...browserPackage];
```

The boundary rules (roadmap 03 §4) block imports from `apps/*`, deep imports into `@repomind/*/src`, and server-only packages (`@repomind/db`, `@repomind/storage`, `@repomind/github/server`, `next`, `server-only`) from browser packages. `@repomind/core` may not import any other `@repomind/*` package.

## Prettier

```js
// prettier.config.mjs
export { default } from "@repomind/config/prettier";
```

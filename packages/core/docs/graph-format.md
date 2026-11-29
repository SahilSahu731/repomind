# RepoMind graph format, version 1

A RepoMind graph is one JSON document describing one repository at one commit, analyzed by one engine version. Tools can read it without RepoMind: the JSON Schema is published as `@repomind/core/schema/graph-v1.json`.

## Top level

| Field          | Type                        | Meaning                                                                                                                                      |
| -------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`       | `"repomind-graph"`          | Always this string.                                                                                                                          |
| `version`      | `1`                         | Bumped only for changes that break readers. New optional fields don't count.                                                                 |
| `engine`       | `{ name, version, compat }` | `compat` changes whenever output for the same input changes.                                                                                 |
| `source`       | object                      | `kind` (`github`/`local`), optional `owner`, `repo`, `commitSha`, `ref`, and `analyzedAt` (ISO 8601 UTC — the only non-deterministic field). |
| `summary`      | object                      | Counts (`files`, `sourceFiles`, `edges`, `packages`, `cycles`, `entryPoints`, `loc`), `languages`, `frameworks`, `truncated`.                |
| `files`        | `FileNode[]`                | Sorted by path (byte order). Edges refer to files by index into this array.                                                                  |
| `packages`     | `PackageNode[]`             | External packages (`npm`, `builtin`, `url`, `unknown`), sorted by name.                                                                      |
| `edges`        | `[from, to, flags][]`       | File imports file. Sorted by `[from, to]`, one entry per pair.                                                                               |
| `packageEdges` | `[from, pkg, flags][]`      | File imports package.                                                                                                                        |
| `workspaces`   | `{ name, dir }[]`           | Monorepo packages, sorted by `dir`.                                                                                                          |
| `entryPoints`  | `{ file, reasons }[]`       | Where execution or routing starts.                                                                                                           |
| `cycles`       | `number[][]`                | Strongly connected components (type-only imports excluded), each sorted.                                                                     |
| `diagnostics`  | object                      | `unresolved` and `skipped` lists (first 2,000 each) and full `totals` by code.                                                               |
| `importSites`  | `ImportSite[]`              | Only in local mode: every import with its 1-based line and column.                                                                           |

## Files

```json
{ "path": "src/lib/cart.ts", "lang": "ts", "kind": "source", "loc": 20, "bytes": 610, "flags": 0 }
```

- `lang`: `ts`, `tsx`, `js`, `jsx`, `json`, `css`, `asset`, `py`, `other`.
- `kind`: `source`, `test`, `story`, `config`, `types`, `generated`, `asset`.
- `workspace`: index into `workspaces`, when the file belongs to one.
- `flags` (bitmask): `1` entry point · `2` barrel (index file that only re-exports) · `4` parse error · `8` too large to parse · `16` orphan.

## Edge flags

| Bit | Name          | Source syntax                                                     |
| --- | ------------- | ----------------------------------------------------------------- |
| 1   | `STATIC`      | `import x from "a"`                                               |
| 2   | `DYNAMIC`     | `import("a")` with a literal                                      |
| 4   | `REQUIRE`     | `require("a")`, `require.resolve("a")`, `import x = require("a")` |
| 8   | `TYPE_ONLY`   | set only if **every** import between the pair is type-only        |
| 16  | `REEXPORT`    | `export … from "a"`                                               |
| 32  | `SIDE_EFFECT` | `import "a"`                                                      |

## Invariants

1. File paths strictly increase; every index is valid.
2. No duplicate pair in `edges` or `packageEdges`. A self-import also appears in `cycles` as `[i]`.
3. `TYPE_ONLY` only appears with `STATIC` and/or `REEXPORT`.
4. A file has the entry flag exactly when it is listed in `entryPoints`.
5. `summary` counts match the arrays.
6. Serializing the same graph twice gives the same bytes (when `analyzedAt` is equal).

# @repomind/core

The RepoMind engine. It turns a folder of JavaScript/TypeScript code into an exact, deterministic dependency graph — **computed from the real import statements, not guessed**.

- Parses with [oxc](https://oxc.rs) (fast, Rust-based) and resolves with TypeScript-compatible rules: `tsconfig` `paths`/`baseUrl`/`extends`, workspace packages and their `exports`, `.js`→`.ts` imports, subpath `#imports`.
- Never runs repository code and never reads `node_modules`. Built output (`dist/`) referenced by a workspace is mapped back to its source.
- Same input, same output: byte-identical JSON apart from `source.analyzedAt`.

## Install

```sh
npm install @repomind/core
```

Requires Node.js 22 or later.

## Usage

```ts
import { analyze, createIndex, hotspots, impact, serializeGraph } from "@repomind/core";

const { graph } = await analyze({ root: "/path/to/repo" });

console.log(graph.summary); // { files, sourceFiles, edges, cycles, entryPoints, frameworks, … }

const ix = createIndex(graph);
const db = ix.pathIndex.get("src/lib/db.ts")!;
const { dependents, entryPoints } = impact(ix, [db]); // what breaks if db.ts changes

await writeFile("graph.json", serializeGraph(graph)); // stable bytes
```

### API

| Function                                          | What it does                                                                                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `analyze(options)`                                | Discover, parse, resolve, and build the graph. Options: `root`, `mode` (`"local"` adds import sites), `limits`, `concurrency`, `signal`, `onProgress`, `config`. |
| `validateGraph(value)`                            | Check a graph against the schema and every format invariant; throws `GraphValidationError`.                                                                      |
| `serializeGraph(graph)`                           | Compact JSON with a fixed key order.                                                                                                                             |
| `loadConfig(root)`                                | Read `.repomind.yml` (the `analysis` section: `exclude`, `aliases`, `entryPoints`).                                                                              |
| `createIndex(graph)`                              | Compressed adjacency for fast queries.                                                                                                                           |
| `neighbors`, `shortestPath`, `impact`, `hotspots` | Graph queries over an index.                                                                                                                                     |

## Graph format

See [docs/graph-format.md](docs/graph-format.md). A JSON Schema ships at `@repomind/core/schema/graph-v1.json`.

## Accuracy

Resolution rules and known, accepted differences from the TypeScript compiler are documented in [docs/resolution.md](docs/resolution.md). A 20-repository benchmark (`pnpm bench:accuracy`) keeps agreement with the compiler at or above 99%.

## License

MIT

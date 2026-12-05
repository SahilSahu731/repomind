/**
 * Browser-safe slice of @repomind/core (published as `@repomind/core/graph`):
 * graph types, constants, serialization, and the query helpers. No Node APIs.
 */
export * from "./graph/types";
export { serializeGraph } from "./graph/serialize";
export { createIndex, hotspots, impact, neighbors, shortestPath, type GraphIndex } from "./query/index";

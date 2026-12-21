/**
 * Browser-safe slice of @repomind/core (published as `@repomind/core/graph`):
 * graph types, constants, serialization, graph diffs, and the query helpers. No Node APIs.
 */
export * from "./graph/types";
export { serializeGraph } from "./graph/serialize";
export {
  diffGraphs,
  emptyGraphDiff,
  isEmptyGraphDiff,
  FILE_FACTS,
  type DiffCycleChange,
  type DiffEdge,
  type DiffEdgeChange,
  type DiffEntryPoint,
  type DiffFile,
  type DiffPackageEdge,
  type DiffUnresolved,
  type FileChange,
  type FileFact,
  type GraphDiff,
} from "./graph/diff";
export { formatGraphDiff, type FormatDiffOptions } from "./graph/formatDiff";
export { createIndex, hotspots, impact, neighbors, shortestPath, type GraphIndex } from "./query/index";
export {
  estimateTokens,
  overview,
  repoAreas,
  ROOT_AREA,
  type Area,
  type Overview,
  type OverviewOptions,
  type RepoAreas,
} from "./query/overview";
export {
  checkChange,
  closestPaths,
  findFiles,
  type ChangeCheck,
  type ChangedFileFacts,
  type FoundFile,
} from "./query/agent";
export {
  FLAG_KINDS,
  godFileThresholds,
  formatHealthFlags,
  fixPrompt,
  healthFlags,
  type FlagKind,
  type HealthFlag,
  type HealthOptions,
} from "./query/health";
export {
  findDuplicates,
  formatDuplicates,
  functionKey,
  type DuplicateFunction,
  type DuplicateGroup,
  type DuplicateOptions,
  type FunctionPrint,
} from "./query/duplicates";
export { fingerprintFunctions, MIN_FUNCTION_TOKENS } from "./dupes/fingerprint";

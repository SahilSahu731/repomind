/**
 * @repomind/core — turns a folder of JavaScript/TypeScript code into an exact,
 * deterministic dependency graph (the RepoMind graph format v1).
 */
export {
  analyze,
  AnalysisAbortedError,
  type AnalyzeOptions,
  type AnalyzeResult,
  type Progress,
} from "./analyze";
export {
  loadConfig,
  parseConfig,
  type AnalysisConfig,
  type ConfigDiagnostic,
  type RepoMindConfig,
} from "./config/loadConfig";
export * from "./graph/types";
export { repoGraphSchema } from "./graph/schema";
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
export { GraphValidationError, validateGraph } from "./graph/validate";
export { ALWAYS_IGNORED_DIRS } from "./discovery/discover";
export { HOSTED_LIMITS, LOCAL_LIMITS, type Limits } from "./limits";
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
export { createParseCache, ParseCache, type FileStamp } from "./extract/cache";
export { createLiveGraph, type LiveGraph, type LiveGraphOptions, type LiveUpdate } from "./live/liveGraph";
export { ENGINE_VERSION } from "./version";
export {
  findDuplicates,
  formatDuplicates,
  functionKey,
  type DuplicateFunction,
  type DuplicateGroup,
  type DuplicateOptions,
  type FunctionPrint,
} from "./query/duplicates";
export { fingerprintable, FunctionIndex } from "./dupes/index";
export { fingerprintFunctions, MIN_FUNCTION_TOKENS } from "./dupes/fingerprint";

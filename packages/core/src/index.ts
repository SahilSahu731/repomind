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
export { GraphValidationError, validateGraph } from "./graph/validate";
export { ALWAYS_IGNORED_DIRS } from "./discovery/discover";
export { HOSTED_LIMITS, LOCAL_LIMITS, type Limits } from "./limits";
export { createIndex, hotspots, impact, neighbors, shortestPath, type GraphIndex } from "./query/index";
export { ENGINE_VERSION } from "./version";

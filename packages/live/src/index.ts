/**
 * @repomind/live — the local live process: watches a repository, keeps its graph current, stores
 * agent sessions, and serves it all on localhost (RM-1807). Node only.
 */
export { createMcpServer, runMcpStdio, type McpOptions } from "./mcp";
export { INFERRED_AGENT, LiveHost, type HookInput, type HookResult, type HostEvents, type LiveHostOptions } from "./host";
export { findLiveServer, readDiscovery, repoPath, EDITORS, startServer, type DiscoveryInfo, type Editor, type LiveServer, type ServerOptions } from "./server";
export {
  ensureStateDir,
  graphHash,
  SessionStore,
  type Flag,
  type Session,
  type StoreOptions,
  type UpdateRecord,
} from "./store";
export { STATE_DIR, watchFolder, type Watcher, type WatcherOptions } from "./watcher";

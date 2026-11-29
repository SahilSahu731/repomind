/**
 * Node.js built-in modules, as a fixed list so results don't depend on the
 * Node version running the engine (05 §3.11).
 */
export const NODE_BUILTINS: ReadonlySet<string> = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "inspector",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "string_decoder",
  "sys",
  "timers",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
]);

/** Built-in subpath modules ("fs/promises"); any other "util/x" is not a built-in. */
export const NODE_BUILTIN_SUBPATHS: ReadonlySet<string> = new Set([
  "assert/strict",
  "dns/promises",
  "fs/promises",
  "inspector/promises",
  "path/posix",
  "path/win32",
  "readline/promises",
  "stream/consumers",
  "stream/promises",
  "stream/web",
  "timers/promises",
  "util/types",
]);

/** Built-ins that only exist with the `node:` prefix. */
export const NODE_PREFIX_ONLY: ReadonlySet<string> = new Set(["test", "sqlite", "sea", "test/reporters"]);

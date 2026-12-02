import { defineConfig } from "tsup";

export default defineConfig({
  // `graph` is the browser-safe slice (types and ENGINE_COMPAT) for the web app and viewer.
  // The parse worker is its own entry so worker threads can load it from dist/.
  entry: { index: "src/index.ts", graph: "src/graph/types.ts", parseWorker: "src/extract/parseWorker.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  dts: { entry: { index: "src/index.ts", graph: "src/graph/types.ts" } },
  sourcemap: true,
  clean: true,
  treeshake: true,
});

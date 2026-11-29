import { defineConfig } from "tsup";

export default defineConfig({
  // The parse worker is its own entry so worker threads can load it from dist/.
  entry: { index: "src/index.ts", parseWorker: "src/extract/parseWorker.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  dts: { entry: { index: "src/index.ts" } },
  sourcemap: true,
  clean: true,
  treeshake: true,
});

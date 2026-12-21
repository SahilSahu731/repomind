import { defineConfig } from "tsup";

export default defineConfig({
  // `png` is its own entry: it uses a native module (resvg) and must never reach browser bundles.
  entry: { index: "src/index.ts", png: "src/png.ts" },
  format: ["esm"],
  target: "node22",
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  external: ["@resvg/resvg-js"],
});

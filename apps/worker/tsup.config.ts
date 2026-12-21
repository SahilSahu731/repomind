import { defineConfig } from "tsup";

/**
 * dist/main.js (the worker), dist/analyzer.js (the forked engine child, 05 §7.2), and the seed CLI.
 * Workspace packages that ship TypeScript source (db, storage, github) are bundled in; Node won't
 * strip types inside node_modules. Their third-party dependencies stay external.
 */
export default defineConfig({
  entry: { main: "src/main.ts", analyzer: "src/analyzer/child.ts", "seed-featured": "src/cli/seedFeatured.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  sourcemap: true,
  clean: true,
  noExternal: [/^@repomind\/(db|storage|github)/],
  esbuildOptions(options) {
    options.conditions = ["react-server", "node", "import"];
  },
});

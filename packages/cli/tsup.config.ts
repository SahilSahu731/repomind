import { cpSync, existsSync } from "node:fs";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  // @repomind/live is private: bundle it. Everything else (core with its parse worker, the native
  // watcher, the MCP SDK) is a normal dependency.
  noExternal: ["@repomind/live"],
  banner: { js: "#!/usr/bin/env node" },
  sourcemap: true,
  clean: true,
  // Ship the live map's static build (packages/app) inside the CLI (RM-1303, RM-1811).
  onSuccess: async () => {
    if (!existsSync("../app/dist/index.html")) throw new Error("Build @repomind/app first (turbo does).");
    cpSync("../app/dist", "dist/app", { recursive: true });
  },
});

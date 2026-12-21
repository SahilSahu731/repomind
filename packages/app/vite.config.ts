import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The standalone map (RM-1303, RM-1811). Relative URLs, so any local server (or a file:// open
// with an inlined graph) can host it; no external requests at runtime.
export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: { "elkjs/lib/elk.bundled.js": fileURLToPath(new URL("./src/no-elk.ts", import.meta.url)) },
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
    target: "es2022",
    chunkSizeWarningLimit: 2000,
  },
  worker: { format: "es" },
});

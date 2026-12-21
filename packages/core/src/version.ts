import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** The @repomind/core package version, read from package.json (works from src/ and dist/). */
export const ENGINE_VERSION: string = (() => {
  for (const candidate of ["../package.json", "../../package.json"]) {
    try {
      const pkg = require(candidate) as { name?: string; version?: string };
      if (pkg.name === "@repomind/core" && pkg.version) return pkg.version;
    } catch {
      // Try the next location.
    }
  }
  return "0.0.0";
})();

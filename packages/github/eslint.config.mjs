import base from "@repomind/config/eslint/base";
import { browserPackage, serverPackage } from "@repomind/config/eslint/boundaries";

// The root entry is isomorphic; only src/server/** may use server-only code.
export default [
  ...base,
  ...browserPackage.map((c) => ({ ...c, ignores: ["src/server/**"] })),
  ...serverPackage.map((c) => ({ ...c, files: ["src/server/**"] })),
];

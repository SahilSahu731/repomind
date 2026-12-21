import { defineProject } from "vitest/config";

export default defineProject({
  // `server-only` throws unless the react-server condition is active.
  resolve: { conditions: ["react-server"] },
  ssr: { resolve: { conditions: ["react-server"] } },
  test: {
    name: "storage",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
  },
});

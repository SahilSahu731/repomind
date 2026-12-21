import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "live",
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    // Watcher tests wait on real file-system events.
    testTimeout: 20_000,
  },
});

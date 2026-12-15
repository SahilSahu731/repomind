import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "agent-bench",
    environment: "node",
    include: ["test/**/*.test.ts"],
    // The end-to-end test copies and scores a small git repository.
    testTimeout: 60_000,
  },
});

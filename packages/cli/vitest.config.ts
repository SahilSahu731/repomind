import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "cli",
    environment: "node",
    include: ["test/**/*.test.ts"],
    // Tests run the CLI as a real process.
    testTimeout: 60_000,
  },
});

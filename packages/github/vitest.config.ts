import { defineProject } from "vitest/config";

export default defineProject({
  resolve: { conditions: ["react-server"] },
  ssr: { resolve: { conditions: ["react-server"] } },
  test: {
    name: "github",
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});

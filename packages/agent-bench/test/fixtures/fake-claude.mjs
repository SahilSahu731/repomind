#!/usr/bin/env node
// Stands in for `claude -p … --output-format stream-json`: fixes the task (adds `sum`) and prints a
// transcript. With a RepoMind MCP server configured, it "calls" repomind_overview and reads less.
import { writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
if (args[0] === "--version") {
  process.stdout.write("9.9.9 (Claude Code)\n");
  process.exit(0);
}
const mcp = JSON.parse(args[args.indexOf("--mcp-config") + 1]);
const withRepomind = Boolean(mcp.mcpServers.repomind);
const cwd = process.cwd();
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
say({ type: "system", subtype: "init", model: args[args.indexOf("--model") + 1], claude_code_version: "9.9.9", mcp_servers: withRepomind ? [{ name: "repomind", status: "connected" }] : [] });
const tools = withRepomind
  ? [{ type: "tool_use", name: "mcp__repomind__repomind_overview", input: {} }, { type: "tool_use", name: "Read", input: { file_path: path.join(cwd, "src/math.js") } }]
  : [
      { type: "tool_use", name: "Glob", input: { pattern: "**/*.js" } },
      { type: "tool_use", name: "Read", input: { file_path: path.join(cwd, "src/index.js") } },
      { type: "tool_use", name: "Read", input: { file_path: path.join(cwd, "src/math.js") } },
    ];
const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: withRepomind ? 100 : 200, cache_creation_input_tokens: 50 };
say({ type: "assistant", message: { id: "m1", content: tools, usage } });
process.stderr.write("some warning on stderr\n");
if (process.env.FAKE_BREAK === "1") writeFileSync(path.join(cwd, "src/math.js"), "export const sum = (a, b) => a + b;\nthis is not javascript\n");
else writeFileSync(path.join(cwd, "src/math.js"), "export const double = (n) => n * 2;\nexport const sum = (a, b) => a + b;\n");
say({ type: "assistant", message: { id: "m2", content: [{ type: "text", text: "Done." }], usage } });
say({ type: "result", subtype: "success", is_error: false, num_turns: 2, duration_ms: 1234, total_cost_usd: withRepomind ? 0.1 : 0.2, usage: { input_tokens: 20, output_tokens: 10, cache_read_input_tokens: withRepomind ? 200 : 400, cache_creation_input_tokens: 100 } });

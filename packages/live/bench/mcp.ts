/**
 * MCP latency benchmark (RM-1808): every tool, called through the SDK's in-memory client, on a
 * synthetic 5,000-file repository.
 *
 *   pnpm bench:mcp [--files 5000] [--check]
 *
 * --check fails when any tool's median exceeds 200 ms.
 */
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { LiveHost } from "../src/host";
import { createMcpServer } from "../src/mcp";

const { values } = parseArgs({
  options: { files: { type: "string", default: "5000" }, check: { type: "boolean", default: false } },
});
const N = Number(values.files);
const BUDGET_MS = 200;
const AREAS = ["core", "data", "ui", "features", "app"];
const fileOf = (i: number) => {
  const area = AREAS[Math.floor((i * AREAS.length) / N)]!;
  return `src/${area}/m${Math.floor(i / 50)}/f${i}.ts`;
};

const root = mkdtempSync(path.join(tmpdir(), "repomind-mcp-"));
try {
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "bench", main: fileOf(N - 1) }));
  for (let i = 0; i < N; i++) {
    const file = path.join(root, fileOf(i));
    mkdirSync(path.dirname(file), { recursive: true });
    // Each file imports a few lower-numbered files: lower areas are lower layers.
    const imports = [1, 13, 97, 401]
      .map((d) => i - d)
      .filter((j) => j >= 0)
      .map(
        (j) =>
          `import { v${j} } from "${path.relative(path.dirname(file), path.join(root, fileOf(j))).replace(/\.ts$/, "")}";`,
      );
    writeFileSync(file, `${imports.join("\n")}\nimport "react";\nexport const v${i} = ${i};\n`);
  }

  let t = performance.now();
  const host = await LiveHost.start({ root, watch: false, persist: false });
  console.log(`host start: ${(performance.now() - t).toFixed(0)} ms (${host.graph.files.length} files)`);
  const server = createMcpServer(host);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: "bench", version: "0" });
  await client.connect(a);

  const mid = fileOf(Math.floor(N / 2));
  const calls: Array<[string, Record<string, unknown>]> = [
    ["repomind_overview", {}],
    ["repomind_dependents", { path: fileOf(10), depth: 2 }],
    ["repomind_dependencies", { path: mid, depth: 2 }],
    ["repomind_check_change", { paths: [fileOf(10), mid] }],
    ["repomind_find", { query: "features m42" }],
    ["repomind_path", { from: fileOf(N - 1), to: fileOf(0) }],
    ["repomind_session_report", {}],
  ];
  const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)]!;
  let worst = 0;
  for (const [name, args] of calls) {
    const times: number[] = [];
    for (let k = 0; k < 7; k++) {
      // Every other call follows an edit, so the per-graph index cache is rebuilt.
      if (k % 2 === 1) {
        appendFileSync(path.join(root, mid), `export const e${name.length}_${k} = 1;\n`);
        await host.update([mid]);
      }
      t = performance.now();
      const r = await client.callTool({ name, arguments: args });
      times.push(performance.now() - t);
      if (r.isError) throw new Error(`${name} failed: ${JSON.stringify(r.content)}`);
    }
    worst = Math.max(worst, median(times));
    console.log(
      `  ${name.padEnd(26)} median ${median(times).toFixed(1).padStart(6)} ms  max ${Math.max(...times).toFixed(1)} ms`,
    );
  }
  await client.close();
  await host.close();
  if (values.check && worst > BUDGET_MS) {
    console.error(`slowest tool median ${worst.toFixed(0)} ms exceeds ${BUDGET_MS} ms`);
    process.exitCode = 1;
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

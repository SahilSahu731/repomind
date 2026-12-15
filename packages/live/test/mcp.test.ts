import { appendFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { LiveHost } from "../src/host";
import { createMcpServer } from "../src/mcp";
import { makeRepo, write } from "./helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const REPO = {
  "package.json": { name: "shop", main: "src/main.ts" },
  "src/main.ts": 'import { checkout } from "./checkout/flow";\nexport const run = checkout;\n',
  "src/checkout/flow.ts":
    'import { cents } from "../lib/money";\nimport { session } from "../auth/session";\nexport const checkout = cents(session);\n',
  "src/auth/session.ts": 'import { cents } from "../lib/money";\nexport const session = cents(1);\n',
  "src/lib/money.ts": 'import "node:crypto";\nexport const cents = (n: number) => n * 100;\n',
  "src/lib/unused.ts": "export const u = 1;\n",
};

async function connect() {
  const { root, cleanup } = makeRepo(REPO);
  cleanups.push(cleanup);
  const host = await LiveHost.start({ root, watch: false });
  cleanups.push(() => host.close());
  const server = createMcpServer(host);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(clientSide);
  cleanups.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  const text = (r: CallToolResult) => (r.content[0] as { text: string }).text;
  return { root, host, client, call, text };
}

describe("MCP server (RM-1808)", () => {
  it("lists the tools with when-to-call descriptions", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "repomind_check_change",
      "repomind_dependencies",
      "repomind_dependents",
      "repomind_find",
      "repomind_overview",
      "repomind_path",
      "repomind_session_report",
      "repomind_similar_functions",
    ]);
    for (const t of tools) {
      expect(t.description).toMatch(/Call this/);
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
    expect(client.getInstructions()).toMatch(/repomind_overview first/);
  });

  it("repomind_overview", async () => {
    const { call, text } = await connect();
    const r = await call("repomind_overview", { budget_tokens: 500 });
    expect(text(r)).toMatch(/^# repomind-live-/);
    expect(text(r)).toContain("## Layers");
    expect(r.structuredContent).toMatchObject({
      layers: [["src/lib"], ["src/auth"], ["src/checkout"], ["src"]],
    });
  });

  it("repomind_dependents, with unknown-path suggestions", async () => {
    const { call, text } = await connect();
    const r = await call("repomind_dependents", { path: "src/lib/money.ts", depth: 3 });
    expect(text(r)).toBe(
      [
        "src/lib/money.ts: 3 dependents within 3 hops (runtime imports)",
        "Depth 1 (2):",
        "  src/auth/session.ts",
        "  src/checkout/flow.ts",
        "Depth 2 (1):",
        "  src/main.ts  [entry point]",
      ].join("\n"),
    );
    expect(r.structuredContent).toMatchObject({ total: 3, entryPoints: ["src/main.ts"] });

    const typo = await call("repomind_dependents", { path: "src/lib/mony.ts" });
    expect(typo.isError).toBe(true);
    expect(text(typo)).toMatch(/No file "src\/lib\/mony.ts".*Closest: src\/lib\/money.ts/);
    expect(typo.structuredContent).toMatchObject({
      suggestions: expect.arrayContaining(["src/lib/money.ts"]),
    });

    const escape = await call("repomind_dependents", { path: "../../etc/passwd" });
    expect(escape.isError).toBe(true);
    expect(text(escape)).toMatch(/not a path inside this repository/);
  });

  it("rejects bad arguments", async () => {
    const { call } = await connect();
    const r = await call("repomind_dependents", { path: "src/lib/money.ts", depth: 9 });
    expect(r.isError).toBe(true);
    const missing = await call("repomind_find", {});
    expect(missing.isError).toBe(true);
  });

  it("repomind_dependencies", async () => {
    const { call, text } = await connect();
    const r = await call("repomind_dependencies", { path: "src/checkout/flow.ts" });
    expect(text(r)).toBe(
      ["src/checkout/flow.ts imports:", "Depth 1 (2):", "  src/auth/session.ts", "  src/lib/money.ts"].join(
        "\n",
      ),
    );
    const money = await call("repomind_dependencies", { path: "src/lib/money.ts" });
    expect(text(money)).toContain("Packages: node:crypto");
  });

  it("repomind_check_change", async () => {
    const { call, text } = await connect();
    const r = await call("repomind_check_change", { paths: ["src/lib/money.ts", "src/lib/new-helper.ts"] });
    const t = text(r);
    expect(t).toMatch(/^Blast radius: 3 files depend on this at runtime \(2 directly\)/);
    expect(t).toContain("Entry points affected (1): src/main.ts");
    expect(t).toContain("src/lib/money.ts: 2 importers, area src/lib (layer 0 of 4)");
    expect(t).toContain("src/lib/new-helper.ts: not in the graph (new file?)");
    expect(r.structuredContent).toMatchObject({ dependents: { total: 3, direct: 2 } });

    const del = await call("repomind_check_change", { paths: ["src/auth/session.ts"], intent: "delete" });
    expect(text(del)).toContain("Deleting src/auth/session.ts breaks 1 import");
    const entry = await call("repomind_check_change", { paths: ["src/main.ts"], intent: "rename" });
    expect(text(entry)).toMatch(/src\/main.ts is an entry point \(package-main\)/);
  });

  it("repomind_find", async () => {
    const { call, text } = await connect();
    const r = await call("repomind_find", { query: "where is the auth session handled?" });
    expect(text(r).split("\n")[0]).toBe("src/auth/session.ts  (1 importer; matched auth, session)");
    const none = await call("repomind_find", { query: "kubernetes" });
    expect(text(none)).toMatch(/No file names match/);
  });

  it("repomind_path, in either direction", async () => {
    const { call, text } = await connect();
    const r = await call("repomind_path", { from: "src/main.ts", to: "src/lib/money.ts" });
    expect(text(r)).toBe("2 hops:\nsrc/main.ts\n  → src/checkout/flow.ts\n  → src/lib/money.ts");
    const back = await call("repomind_path", { from: "src/lib/money.ts", to: "src/main.ts" });
    expect(text(back)).toMatch(/does not depend on src\/main.ts, but the reverse holds/);
    expect(back.structuredContent).toMatchObject({ reversed: true });
    const none = await call("repomind_path", { from: "src/lib/unused.ts", to: "src/main.ts" });
    expect(text(none)).toMatch(/No import chain/);
  });

  it("repomind_similar_functions finds an existing function for a renamed draft (RM-1805)", async () => {
    const { root, host, call, text } = await connect();
    write(
      root,
      "src/lib/time.ts",
      `export function formatDuration(ms: number): string {
  if (ms < 0) throw new RangeError("negative");
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return \`\${seconds}s\`;
  const parts = [\`\${minutes}m\`];
  if (seconds > 0) parts.push(\`\${seconds}s\`);
  return parts.join(" ");
}
`,
    );
    await host.update(["src/lib/time.ts"]);
    const draft = `const elapsedLabel = (d: number) => {
  if (d < 0) throw new RangeError("bad")
  const s = Math.floor(d / 1e3)
  const m = Math.floor(s / 60)
  const r = s % 60
  if (m === 0) return \`\${r} s\`
  const out = [\`\${m} m\`]
  if (r > 0) out.push(\`\${r} s\`)
  return out.join(", ")
}`;
    const r = await call("repomind_similar_functions", { code: draft });
    expect(text(r)).toContain("src/lib/time.ts:1-10  formatDuration");
    const unrelated = await call("repomind_similar_functions", {
      code: "for (const item of list) { if (item.done) total += item.price * item.qty; else pending.push({ id: item.id, at: Date.now() }); }",
    });
    expect(text(unrelated)).toMatch(/No existing function|too short/);
    expect(text(await call("repomind_similar_functions", {}))).toBe("No near-duplicate functions.");
  });

  it("repomind_session_report shows what this agent changed", async () => {
    const { root, host, call, text } = await connect();
    const sessions = host.store.sessions({ openOnly: true });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.agent).toBe("test-agent");

    const empty = await call("repomind_session_report");
    expect(text(empty)).toContain("No structural changes.");

    // The agent adds a file and a cycle; the watcher is off here, so tools refresh the paths they're given.
    write(
      root,
      "src/lib/fx.ts",
      'import { checkout } from "../checkout/flow";\nexport const fx = checkout;\n',
    );
    appendFileSync(`${root}/src/lib/money.ts`, 'import "./fx";\n');
    await host.update(["src/lib/fx.ts", "src/lib/money.ts"]);
    const report = await call("repomind_session_report");
    expect(text(report)).toContain("New cycles (1):");
    expect(text(report)).toContain("src/lib/fx.ts");
    expect(report.structuredContent).toMatchObject({
      diff: { files: { added: [expect.objectContaining({ path: "src/lib/fx.ts" })] } },
    });
    // Problems come first, each with a fix to act on.
    const lines = text(report).split("\n");
    expect(lines[1]).toMatch(/^Problems to fix before you finish \(\d+\):$/);
    expect(lines[2]).toMatch(/^ {2}\[error\] New import cycle/);
    expect(lines[3]).toMatch(/^ {4}Fix: /);
    expect(text(report)).toMatch(/\[warning\] .*src\/lib\/fx.ts/);
    const flags = (report.structuredContent as { flags: Array<{ kind: string }> }).flags;
    expect(flags.map((f) => f.kind)).toEqual(["cycle-introduced", "layer-violation"]);

    // check_change on a flagged file repeats what is open for it.
    const check = await call("repomind_check_change", { paths: ["src/lib/fx.ts"] });
    expect(text(check)).toContain("Already flagged in this session for these files:");
    expect(text(check)).toContain("[error] New import cycle");
    const clean = await call("repomind_check_change", { paths: ["src/main.ts"] });
    expect(text(clean)).not.toContain("Already flagged");
  });

  it("refreshes the files an agent asks about, even before the watcher reports them", async () => {
    const { root, call, text } = await connect();
    write(root, "src/lib/fresh.ts", 'import "./money";\n');
    const r = await call("repomind_dependents", { path: "src/lib/money.ts" });
    expect(text(r)).not.toContain("fresh.ts"); // not named, not yet watched
    const d = await call("repomind_dependencies", { path: "src/lib/fresh.ts" });
    expect(text(d)).toContain("src/lib/money.ts");
  });

  it("works over stdio as a real process", { timeout: 60_000 }, async () => {
    const { root, cleanup } = makeRepo(REPO);
    cleanups.push(cleanup);
    const require = createRequire(import.meta.url);
    const tsx = path.join(path.dirname(require.resolve("tsx/package.json")), "dist/cli.mjs");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [tsx, path.join(here, "fixtures/mcp-stdio.ts"), root],
      stderr: "pipe",
    });
    const client = new Client({ name: "stdio-agent", version: "1.0.0" });
    await client.connect(transport);
    const r = (await client.callTool({
      name: "repomind_dependents",
      arguments: { path: "src/auth/session.ts" },
    })) as CallToolResult;
    expect((r.content[0] as { text: string }).text).toContain("src/checkout/flow.ts");

    // The watcher is on in the real process: an edit shows up in the session report.
    write(root, "src/extra.ts", 'import "./main";\n');
    let report = "";
    for (let i = 0; i < 50 && !report.includes("src/extra.ts"); i++) {
      await new Promise((res) => setTimeout(res, 100));
      const s = (await client.callTool({ name: "repomind_session_report", arguments: {} })) as CallToolResult;
      report = (s.content[0] as { text: string }).text;
    }
    expect(report).toContain("Files added (1):");
    await client.close();
    // Closing the connection ends the process and removes nothing but its own state.
    expect(existsSync(path.join(root, ".repomind/live.db"))).toBe(true);
  });
});

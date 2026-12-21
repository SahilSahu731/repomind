/**
 * `repomind init`: sets a repository up for coding agents in one step. Writes the MCP server
 * into each client's project config (merging, never clobbering other servers), adds a short
 * instruction block to AGENTS.md / CLAUDE.md, and optionally a CI workflow. Idempotent.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EXIT, UsageError, type Output } from "./output";
import { installHooks } from "./hooks";

export const CLIENTS = ["claude", "cursor", "vscode"] as const;
export type Client = (typeof CLIENTS)[number];

const SERVER_ARGS = ["-y", "repomind", "mcp"];

const CONFIG: Record<Client, { file: string; label: string; key: "mcpServers" | "servers"; entry: Record<string, unknown> }> = {
  claude: { file: ".mcp.json", label: "Claude Code", key: "mcpServers", entry: { command: "npx", args: SERVER_ARGS } },
  cursor: { file: ".cursor/mcp.json", label: "Cursor", key: "mcpServers", entry: { command: "npx", args: SERVER_ARGS } },
  vscode: { file: ".vscode/mcp.json", label: "VS Code", key: "servers", entry: { type: "stdio", command: "npx", args: SERVER_ARGS } },
};

const MARK_START = "<!-- repomind:start -->";
const MARK_END = "<!-- repomind:end -->";
export const INSTRUCTIONS = `${MARK_START}
## RepoMind

This repository has the RepoMind MCP server, which knows its exact import graph.

- Call \`repomind_overview\` first when you need to orient yourself.
- Before editing shared code, or deleting or renaming any file, call \`repomind_check_change\` on the files you plan to touch.
- Use \`repomind_find\` instead of listing folders, and \`repomind_dependents\` before changing a file's exports.
- Before writing a new helper, pass your draft to \`repomind_similar_functions\`: reuse an existing function rather than adding a copy.
- Before you finish, call \`repomind_session_report\` and fix every problem it lists.
${MARK_END}
`;

export const WORKFLOW = `name: repomind
on: pull_request
jobs:
  structure:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      # Fails on new import cycles and broken imports; warnings are annotated, not fatal.
      - run: npx -y repomind check --base origin/\${{ github.base_ref }}
`;

type Result = { file: string; status: "added" | "updated" | "unchanged" | "skipped"; note: string };

/** Which clients to configure: as asked, or Claude Code plus any editor whose folder exists. */
export function pickClients(root: string, requested: string | undefined): Client[] {
  if (requested === undefined) {
    const found: Client[] = ["claude"];
    if (existsSync(path.join(root, ".cursor"))) found.push("cursor");
    if (existsSync(path.join(root, ".vscode"))) found.push("vscode");
    return found;
  }
  const names = requested.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (names.includes("all")) return [...CLIENTS];
  const bad = names.filter((n) => !(CLIENTS as readonly string[]).includes(n));
  if (bad.length || names.length === 0)
    throw new UsageError(`--client takes ${CLIENTS.join(", ")} or all (comma-separated); got "${requested}"`);
  return [...new Set(names as Client[])];
}

function sameEntry(a: unknown, b: Record<string, unknown>): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function configure(root: string, client: Client, dryRun: boolean): Result {
  const { file, key, entry, label } = CONFIG[client];
  const full = path.join(root, file);
  let doc: Record<string, unknown> = {};
  let existed = false;
  if (existsSync(full)) {
    existed = true;
    try {
      const parsed: unknown = JSON.parse(readFileSync(full, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      doc = parsed as Record<string, unknown>;
    } catch {
      return { file, status: "skipped", note: `${label}: couldn't read it as JSON (comments?); add the repomind server by hand` };
    }
  }
  const servers = (doc[key] && typeof doc[key] === "object" ? doc[key] : {}) as Record<string, unknown>;
  if (sameEntry(servers.repomind, entry)) return { file, status: "unchanged", note: `${label}: already set up` };
  const status = servers.repomind === undefined ? (existed ? "updated" : "added") : "updated";
  doc[key] = { ...servers, repomind: entry };
  if (!dryRun) {
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(doc, null, 2)}\n`);
  }
  return { file, status, note: `${label}: ${status === "added" ? "created with" : "added"} the repomind server` };
}

/** Appends (or refreshes) the instruction block in AGENTS.md and CLAUDE.md; creates AGENTS.md if neither exists. */
function instruct(root: string, dryRun: boolean): Result[] {
  const targets = ["AGENTS.md", "CLAUDE.md"].filter((f) => existsSync(path.join(root, f)));
  if (targets.length === 0) targets.push("AGENTS.md");
  return targets.map((file) => {
    const full = path.join(root, file);
    const before = existsSync(full) ? readFileSync(full, "utf8") : "";
    const start = before.indexOf(MARK_START);
    const end = before.indexOf(MARK_END);
    let after: string;
    if (start >= 0 && end > start) after = before.slice(0, start) + INSTRUCTIONS.trimEnd() + before.slice(end + MARK_END.length);
    else after = before ? `${before.replace(/\s*$/, "")}\n\n${INSTRUCTIONS}` : INSTRUCTIONS;
    if (after === before) return { file, status: "unchanged", note: "agent instructions already there" };
    if (!dryRun) writeFileSync(full, after);
    return { file, status: before ? "updated" : "added", note: before ? "added instructions for agents" : "created with instructions for agents" };
  });
}

function workflow(root: string, dryRun: boolean): Result {
  const file = ".github/workflows/repomind.yml";
  const full = path.join(root, file);
  if (existsSync(full)) return { file, status: "unchanged", note: "CI workflow already there" };
  if (!dryRun) {
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, WORKFLOW);
  }
  return { file, status: "added", note: "CI check on every pull request" };
}

export function init(
  root: string,
  options: { client?: string | undefined; instructions: boolean; ci: boolean; dryRun: boolean; hooks?: boolean },
  out: Output,
): number {
  const clients = pickClients(root, options.client);
  const results = [
    ...clients.map((c) => configure(root, c, options.dryRun)),
    ...(options.instructions ? instruct(root, options.dryRun) : []),
    ...(options.ci ? [workflow(root, options.dryRun)] : []),
    ...(options.hooks ? [installHooks(root, { dryRun: options.dryRun })] : []),
  ];
  const icon: Record<string, string> = { removed: out.style("dim", "-"), added: out.style("green", "+"), updated: out.style("green", "~"), unchanged: out.style("dim", "="), skipped: out.style("yellow", "!") };
  out.line(`${out.style("bold", "RepoMind")} · setting up ${root}${options.dryRun ? out.style("yellow", " (dry run: nothing written)") : ""}`);
  out.line("");
  const width = Math.max(...results.map((r) => r.file.length));
  for (const r of results) out.line(`  ${icon[r.status]} ${r.file.padEnd(width)}  ${out.style("dim", r.note)}`);
  out.line("");
  out.line(out.style("bold", "Next"));
  if (clients.includes("claude")) out.line("  • Claude Code: start `claude` here and approve the repomind server when asked.");
  if (clients.includes("cursor")) out.line("  • Cursor: enable repomind under Settings → MCP.");
  if (clients.includes("vscode")) out.line("  • VS Code: open the Chat view in agent mode; repomind is listed under tools.");
  out.line("  • Watch it work: npx repomind live");
  if (!options.ci) out.line("  • Add the CI check too: npx repomind init --ci");
  if (!options.hooks && clients.includes("claude"))
    out.line("  • Report problems to Claude after each edit: npx repomind hooks install");
  return EXIT.ok;
}

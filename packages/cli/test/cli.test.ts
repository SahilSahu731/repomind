import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { analyze } from "@repomind/core";
import { SessionStore } from "@repomind/live";
import { afterEach, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(here, "../src/cli.ts");
const require = createRequire(import.meta.url);
const TSX = path.join(path.dirname(require.resolve("tsx/package.json")), "dist/cli.mjs");
const VERSION = (require("../package.json") as { version: string }).version;

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function write(root: string, rel: string, text: string) {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

/** A temporary git repository with one commit. */
function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), "repomind-cli-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  write(root, "package.json", JSON.stringify({ name: "demo", main: "src/main.ts" }));
  write(root, "src/main.ts", 'import { a } from "./lib/a";\nexport const m = a;\n');
  write(root, "src/lib/a.ts", 'import { b } from "./b";\nexport const a = b;\n');
  write(root, "src/lib/b.ts", "export const b = 1;\n");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: GIT_ENV, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return root;
}

function run(args: string[], env: Record<string, string> = {}, input?: string): { code: number; out: string; err: string } {
  try {
    const out = execFileSync(process.execPath, [TSX, CLI, ...args], {
      encoding: "utf8",
      ...(input === undefined ? {} : { input }),
      env: { ...process.env, NO_COLOR: "1", GITHUB_ACTIONS: "", ...env },
      stdio: "pipe",
    });
    return { code: 0, out, err: "" };
  } catch (error) {
    const e = error as { status: number; stdout: string; stderr: string };
    return { code: e.status, out: e.stdout, err: e.stderr };
  }
}

describe("repomind CLI (RM-1810)", () => {
  it("prints version and help, and refuses bad usage with exit 2", () => {
    expect(run(["--version"])).toMatchObject({ code: 0, out: `${VERSION}\n` });
    const help = run(["--help"]);
    expect(help.code).toBe(0);
    expect(help.out).toContain("claude mcp add repomind -- npx -y repomind mcp");
    expect(run(["report", "--help"]).out).toContain("--since");
    expect(run(["open", "--help"]).out).toContain("--no-open");
    expect(run(["--port", "nope"]).code).toBe(2); // no command: the same as `open`
    expect(run(["nope"])).toMatchObject({ code: 2, err: expect.stringContaining('unknown command "nope"') });
    expect(run(["overview", "--budget", "x"]).code).toBe(2);
    expect(run(["overview", "--wat"]).code).toBe(2);
    expect(run(["overview", "/no/such/folder"]).code).toBe(2);
  });

  it("init: writes MCP config and agent instructions, merges, and is idempotent", () => {
    const root = repo();
    const read = (f: string) => readFileSync(path.join(root, f), "utf8");
    const server = { command: "npx", args: ["-y", "repomind", "mcp"] };

    // Dry run writes nothing.
    expect(run(["init", root, "--dry-run"]).out).toContain("dry run");
    expect(existsSync(path.join(root, ".mcp.json"))).toBe(false);

    // A Cursor folder with another server already configured, and an existing CLAUDE.md.
    write(root, ".cursor/mcp.json", JSON.stringify({ mcpServers: { other: { command: "x" } } }));
    write(root, "CLAUDE.md", "# Project\n\nRules.\n");
    const first = run(["init", root]);
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/\+ \.mcp\.json/);
    expect(JSON.parse(read(".mcp.json"))).toEqual({ mcpServers: { repomind: server } });
    expect(JSON.parse(read(".cursor/mcp.json"))).toEqual({ mcpServers: { other: { command: "x" }, repomind: server } });
    expect(existsSync(path.join(root, ".vscode/mcp.json"))).toBe(false); // no .vscode/ folder
    expect(read("CLAUDE.md")).toMatch(/^# Project\n\nRules\.\n\n<!-- repomind:start -->[\s\S]*repomind_session_report[\s\S]*<!-- repomind:end -->\n$/);
    expect(existsSync(path.join(root, "AGENTS.md"))).toBe(false);

    // Running again changes nothing.
    const before = read("CLAUDE.md");
    const again = run(["init", root]);
    expect(again.out).not.toMatch(/^ {2}[+~] /m);
    expect(read("CLAUDE.md")).toBe(before);

    // Explicit clients and CI; a config that isn't plain JSON is left alone.
    write(root, ".vscode/mcp.json", "// comments\n{}");
    const all = run(["init", root, "--client", "all", "--ci", "--skip-instructions"]);
    expect(all.code).toBe(0);
    expect(all.out).toMatch(/! \.vscode\/mcp\.json\s+VS Code: couldn't read it as JSON/);
    expect(read(".vscode/mcp.json")).toBe("// comments\n{}");
    expect(read(".github/workflows/repomind.yml")).toContain("npx -y repomind check --base origin/");
    expect(run(["init", root, "--client", "emacs"])).toMatchObject({ code: 2 });
  });

  it("overview", () => {
    const root = repo();
    const r = run(["overview", root, "--budget", "400"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(new RegExp(`^# ${path.basename(root)}`));
    expect(r.out).toContain("L0: src/lib");
    const json = JSON.parse(run(["overview", root, "--json"]).out) as { tokens: number };
    expect(json.tokens).toBeGreaterThan(10);
  });

  it("export: every format, focus, hide and usage errors (RM-1306)", () => {
    const root = repo();
    write(root, "src/lib/a.test.ts", 'import "./a";\n');
    const json = JSON.parse(run(["export", root]).out) as { files: Array<{ path: string }> };
    expect(json.files.map((f) => f.path)).toContain("src/lib/b.ts");
    expect(run(["export", root, "--format", "mermaid"]).out).toMatchInlineSnapshot(`
      "flowchart LR
        n0["main.ts"]
        n1["a.ts"]
        n2["b.ts"]
        n1 --> n2
        n0 --> n1
      "
    `);
    expect(run(["export", root, "--format", "dot", "--focus", "src/lib/b.ts"]).out).toMatchInlineSnapshot(`
      "digraph repomind {
        rankdir=LR;
        node [shape=box, style="rounded", fontname="Helvetica"];
        subgraph cluster_0 {
          label="src/lib";
          "f:src/lib/a.ts" [label="a.ts"];
          "f:src/lib/b.ts" [label="b.ts"];
        }
        "f:src/lib/a.ts" -> "f:src/lib/b.ts";
      }
      "
    `);
    expect(run(["export", root, "--format", "mermaid", "--hide", "none"]).out).toContain("a.test.ts");
    const svg = run(["export", root, "--format", "svg", "--theme", "dark"]).out;
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>\n$/);
    const png = path.join(root, "map.png");
    expect(run(["export", root, "--out", png]).code).toBe(0);
    expect(readFileSync(png).subarray(1, 4).toString()).toBe("PNG");

    expect(run(["export", root, "--format", "png"])).toMatchObject({ code: 2, err: expect.stringContaining("--out") });
    expect(run(["export", root, "--format", "gif"]).code).toBe(2);
    expect(run(["export", root, "--hide", "bugs"]).code).toBe(2);
    expect(run(["export", root, "--format", "dot", "--focus", "nope.ts"]).code).toBe(2);
    expect(run(["export", root, "--format", "dot", "--depth", "2"]).code).toBe(2);
  }, 60_000);

  it("diff: refs and the working tree, in every format, without touching the checkout (RM-1306)", () => {
    const root = repo();
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: GIT_ENV, encoding: "utf8" });
    write(root, "src/lib/b.ts", 'import { a } from "./a";\nexport const b = 1;\nexport const c = () => a;\n');
    write(root, "src/new`file.ts", 'import "./main";\n');
    write(root, "staged.txt", "x");
    git("add", "staged.txt");
    const before = [git("status", "--porcelain"), git("rev-parse", "HEAD"), git("stash", "list"), readFileSync(path.join(root, "src/lib/b.ts"), "utf8")];

    const text = run(["diff", "HEAD", "--dir", root]);
    expect(text.code).toBe(0);
    expect(text.out).toContain("New cycles (1)");
    const md = run(["diff", "HEAD", "--dir", root, "--format", "markdown"]).out;
    expect(md).toContain("### Structure changes since `HEAD (");
    expect(md).toContain("```mermaid\nflowchart LR");
    expect(md).toContain("- `` src/new`file.ts ``");
    // main.ts itself didn't change; it is drawn because a new import points at it. Nothing else is.
    expect(md.match(/^ {2}n\d+\[/gm)).toHaveLength(4);
    const json = JSON.parse(run(["diff", "HEAD", "--dir", root, "--format", "json"]).out) as { diff: { files: { added: unknown[] } } };
    expect(json.diff.files.added).toHaveLength(1);

    expect([git("status", "--porcelain"), git("rev-parse", "HEAD"), git("stash", "list"), readFileSync(path.join(root, "src/lib/b.ts"), "utf8")]).toEqual(before);

    git("add", "-A");
    git("commit", "-q", "-m", "second");
    expect(run(["diff", "HEAD~1", "HEAD", "--dir", root]).out).toContain("New cycles (1)");
    expect(run(["diff", "HEAD", "--dir", root]).out).toBe("No structural changes.\n");
    expect(run(["diff", "--dir", root]).code).toBe(2);
    expect(run(["diff", "no-such-ref", "--dir", root]).code).toBe(2);
  }, 60_000);

  it("check --base reports functions copied since the base (RM-1805)", () => {
    const root = repo();
    const fn = (name: string, v: string) =>
      `export function ${name}(${v}: number[]): number {\n  let total = 0;\n  for (const x of ${v}) {\n    if (x < 0) continue;\n    total += x * 2;\n  }\n  if (total > 100) return 100;\n  return Math.round(total / ${v}.length);\n}\n`;
    write(root, "src/lib/score.ts", fn("score", "values"));
    execFileSync("git", ["add", "-A"], { cwd: root, env: GIT_ENV });
    execFileSync("git", ["commit", "-q", "-m", "score"], { cwd: root, env: GIT_ENV });
    write(root, "src/lib/rate.ts", fn("rate", "items"));
    const r = run(["check", root, "--base", "HEAD"]);
    expect(r.out).toContain("duplicate-function");
    expect(r.out).toContain("rate() in src/lib/rate.ts");
    expect(r.code).toBe(0); // a warning, not an error
  }, 30_000);

  it("dupes: renamed copies, with --json and option checks (RM-1805)", () => {
    const root = repo();
    const fn = (name: string, v: string) =>
      `export function ${name}(${v}: number[]): number {\n  let total = 0;\n  for (const x of ${v}) {\n    if (x < 0) continue;\n    total += x * 2;\n  }\n  if (total > 100) return 100;\n  return Math.round(total / ${v}.length);\n}\n`;
    write(root, "src/lib/score.ts", fn("score", "values"));
    write(root, "src/lib/rate.ts", fn("rate", "items"));
    const r = run(["dupes", root, "--min-tokens", "20"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("2 functions, 100% alike");
    expect(r.out).toContain("src/lib/rate.ts:1-9  rate");
    const json = JSON.parse(run(["dupes", root, "--min-tokens", "20", "--json"]).out) as { groups: unknown[] };
    expect(json.groups).toHaveLength(1);
    expect(run(["dupes", root, "--min-tokens", "500"]).out).toBe("No near-duplicate functions.\n");
    expect(run(["dupes", root, "--threshold", "2"]).code).toBe(2);
  });

  it("check: all findings, only new ones with --base, and GitHub annotations", () => {
    const root = repo();
    expect(run(["check", root])).toMatchObject({ code: 0, out: expect.stringContaining("No import cycles") });

    write(root, "src/lib/b.ts", 'import "./a";\nimport "./missing";\nexport const b = 1;\n');
    const all = run(["check", root]);
    expect(all.code).toBe(1);
    expect(all.out).toContain("2 findings:");
    expect(all.out).toContain("import cycle: src/lib/a.ts → src/lib/b.ts → src/lib/a.ts");
    expect(all.out).toMatch(/unresolved src\/lib\/b\.ts:2 {2}import "\.\/missing" does not resolve/);
    expect(run(["check", root, "--max-findings", "2"]).code).toBe(0);

    const gh = run(["check", root, "--base", "HEAD", "--format", "github"]);
    expect(gh.code).toBe(1);
    const annotations = gh.out.trim().split("\n");
    expect(annotations).toHaveLength(2);
    expect(annotations[0]).toMatch(
      /^::error file=src\/lib\/a\.ts,line=1,title=RepoMind cycle-introduced::New import cycle between src\/lib\/a\.ts, src\/lib\/b\.ts\.%0ABreak the import cycle/,
    );
    expect(annotations[1]).toMatch(
      /^::error file=src\/lib\/b\.ts,line=2,title=RepoMind broken-import::src\/lib\/b\.ts imports "\.\/missing", which doesn't resolve\.%0A/,
    );
    expect(run(["check", root, "--format", "json"]).out).toContain('"kind": "cycle"');
    // GITHUB_ACTIONS switches the default format.
    expect(run(["check", root], { GITHUB_ACTIONS: "true" }).out).toMatch(/^::error /);
  });

  it("check --base: warnings and notes are shown but only errors fail", () => {
    const root = repo();
    expect(run(["check", root, "--base", "HEAD"]).out).toContain("No new problems introduced since HEAD.");
    write(root, "src/lib/unused.ts", "export const u = 1;\n");
    const r = run(["check", root, "--base", "HEAD"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("1 finding introduced since HEAD:");
    expect(r.out).toMatch(/orphan src\/lib\/unused\.ts:1 {2}src\/lib\/unused\.ts is new and nothing imports it\./);
    expect(r.out).toMatch(/Fix: src\/lib\/unused\.ts was added but nothing imports it/);
    expect(run(["check", root, "--base", "HEAD", "--format", "github"]).out).toMatch(/^::notice file=src\/lib\/unused\.ts/);
    const json = JSON.parse(run(["check", root, "--base", "HEAD", "--format", "json"]).out) as {
      findings: Array<{ kind: string; severity: string; fix: string }>;
    };
    expect(json.findings).toEqual([expect.objectContaining({ kind: "orphan", severity: "info" })]);
  });

  it("report --since <git-ref>, and refuses option-like refs", () => {
    const root = repo();
    write(root, "src/lib/c.ts", 'import { b } from "./b";\nexport const c = b;\n');
    const r = run(["report", root, "--since", "HEAD"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^Since HEAD \([0-9a-f]{10}\)/);
    expect(r.out).toContain("Files added (1):\n  src/lib/c.ts");
    expect(r.out).toContain("src/lib/c.ts → src/lib/b.ts");
    expect(run(["report", root, "--since", "--output=/tmp/x"])).toMatchObject({ code: 2 });
    expect(run(["report", root, "--since", "no-such-branch"])).toMatchObject({
      code: 2,
      err: expect.stringContaining('unknown git ref "no-such-branch"'),
    });
  });

  it("report on a sub-folder of a git repository compares the same sub-folder", () => {
    const root = repo();
    write(root, "src/lib/d.ts", "export const d = 1;\n");
    const r = run(["report", path.join(root, "src"), "--since", "HEAD", "--json"]);
    const { diff } = JSON.parse(r.out) as { diff: { files: { added: Array<{ path: string }> } } };
    expect(diff.files.added.map((f) => f.path)).toEqual(["lib/d.ts"]);
  });

  it("report since the latest agent session", async () => {
    const root = repo();
    expect(run(["report", root]).code).toBe(2);
    const store = SessionStore.open(root);
    const graph = (await analyze({ root, mode: "local" })).graph;
    store.startSession(graph, { agent: "claude-code", label: "add c" });
    store.close();
    write(root, "src/lib/c.ts", 'import "./c";\n');
    const r = run(["report", root]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^Since session [0-9a-f]{8} \(claude-code, add c, started /);
    expect(r.out).toContain("Problems to fix (2):\n  [error] src/lib/c.ts now imports itself.\n    Fix: ");
    expect(r.out).toContain("New cycles (1):");
  });

  it("mcp: serves the tools over stdio and exits when the client goes", async () => {
    const root = repo();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [TSX, CLI, "mcp", root],
      stderr: "pipe",
    });
    let stderr = "";
    transport.stderr!.on("data", (d: Buffer) => (stderr += d.toString()));
    const client = new Client({ name: "cli-test", version: "1.0.0" });
    await client.connect(transport);
    const r = (await client.callTool({
      name: "repomind_dependents",
      arguments: { path: "src/lib/b.ts" },
    })) as CallToolResult;
    expect((r.content[0] as { text: string }).text).toContain("src/lib/a.ts");
    const pid = transport.pid!;
    await client.close();
    await expect.poll(() => alive(pid), { timeout: 10_000 }).toBe(false);
    // Shutdown is clean: no crash output (a re-entrant close once overflowed the stack here).
    expect(stderr).not.toMatch(/Error|Exception/);
  });

  it("live: prints structural changes and shuts down cleanly", async () => {
    const root = repo();
    const child = spawn(process.execPath, [TSX, CLI, "live", root, "--port", "0"], {
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    cleanups.push(() => child.kill("SIGKILL"));
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    await expect.poll(() => out, { timeout: 30_000 }).toMatch(/API http:\/\/127\.0\.0\.1:\d+/);
    expect(existsSync(path.join(root, ".repomind/live.json"))).toBe(true);

    write(root, "src/lib/b.ts", 'import "./a";\nexport const b = 1;\n');
    await expect.poll(() => out, { timeout: 15_000 }).toMatch(/imports \+1 · 1 NEW CYCLE/);

    const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
    child.kill("SIGINT");
    expect(await exited).toBe(0);
    expect(existsSync(path.join(root, ".repomind/live.json"))).toBe(false);
  });
});

describe("agent bridge (RM-1809)", () => {
  /** Claude Code's hook stdin for one event. */
  const payload = (root: string, event: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ session_id: "cc-session-1", transcript_path: "/dev/null", cwd: root, hook_event_name: event, ...extra });
  const edit = (root: string, rel: string) =>
    payload(root, "PostToolUse", { tool_name: "Edit", tool_input: { file_path: path.join(root, rel) }, tool_response: {} });
  const hook = (root: string, event: string, input: string) => run(["hook", event], {}, input);
  const decision = (out: string) => (out.trim() ? (JSON.parse(out) as { decision: string; reason: string }) : null);

  it("hooks install: merges into .claude/settings.json, is idempotent, and uninstalls cleanly", () => {
    const root = repo();
    write(root, ".claude/settings.json", JSON.stringify({
      permissions: { allow: ["Bash(ls)"] },
      hooks: { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] }] },
    }));
    const first = run(["hooks", "install", root]);
    expect(first.code).toBe(0);
    expect(first.out).toContain("~ .claude/settings.json");
    const doc = JSON.parse(readFileSync(path.join(root, ".claude/settings.json"), "utf8")) as {
      permissions: unknown;
      hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]>;
    };
    expect(doc.permissions).toEqual({ allow: ["Bash(ls)"] });
    expect(Object.keys(doc.hooks).sort()).toEqual(["PostToolUse", "SessionEnd", "SessionStart", "Stop"]);
    expect(doc.hooks.PostToolUse).toEqual([
      { matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] },
      { matcher: "Write|Edit|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: "npx -y repomind hook post-edit" }] },
    ]);
    expect(doc.hooks.Stop![0]!.hooks[0]!.command).toBe("npx -y repomind hook stop");
    expect(run(["hooks", "install", root]).out).toContain("= .claude/settings.json");

    expect(run(["hooks", "install", root, "--local", "--dry-run"]).out).toContain("dry run");
    expect(existsSync(path.join(root, ".claude/settings.local.json"))).toBe(false);

    expect(run(["hooks", "uninstall", root]).code).toBe(0);
    const after = JSON.parse(readFileSync(path.join(root, ".claude/settings.json"), "utf8")) as { hooks: unknown };
    expect(after.hooks).toEqual({ PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] }] });

    write(root, ".claude/settings.json", "{ // comments\n}");
    expect(run(["hooks", "install", root]).code).toBe(3);
    expect(run(["hooks", "frobnicate", root]).code).toBe(2);
    expect(run(["hooks"]).code).toBe(2);
  });

  it("init --hooks adds the hooks too", () => {
    const root = repo();
    expect(run(["init", root, "--hooks"]).out).toContain(".claude/settings.json");
    expect(readFileSync(path.join(root, ".claude/settings.json"), "utf8")).toContain("repomind hook stop");
  });

  /** One scripted Claude Code session, hook by hook, as Claude Code would call them. */
  function scriptedSession(root: string) {
    expect(hook(root, "session-start", payload(root, "SessionStart", { source: "startup" }))).toMatchObject({ code: 0, out: "" });

    // Claude edits a file harmlessly: nothing to say.
    write(root, "src/lib/b.ts", "export const b = 2;\n");
    expect(hook(root, "post-edit", edit(root, "src/lib/b.ts")).out).toBe("");

    // Claude closes an import cycle: the edit's result comes back as a fix-this instruction.
    write(root, "src/lib/b.ts", 'import "./a";\nexport const b = 2;\n');
    const r = hook(root, "post-edit", edit(root, "src/lib/b.ts"));
    expect(r.code).toBe(0);
    const told = decision(r.out)!;
    expect(told.decision).toBe("block");
    expect(told.reason).toMatch(/your last edit introduced/);
    expect(told.reason).toMatch(/1\. \[error\] .*cycle/i);
    expect(told.reason).toContain("Fix:");
    // Told once: the next edit doesn't repeat it.
    expect(hook(root, "post-edit", edit(root, "src/lib/b.ts")).out).toBe("");

    // Claude tries to stop with the cycle still there: asked once to fix it.
    const stop = decision(hook(root, "stop", payload(root, "Stop", { stop_hook_active: false })).out)!;
    expect(stop.decision).toBe("block");
    expect(stop.reason).toContain("before you finish");
    expect(hook(root, "stop", payload(root, "Stop", { stop_hook_active: true })).out).toBe("");

    // `repomind fix` gives the same instruction by hand.
    const fixed = run(["fix", root]);
    expect(fixed.code).toBe(0);
    expect(fixed.out).toMatch(/\[error\]/);

    // Claude fixes it; stopping is fine now; the session ends with Claude's.
    write(root, "src/lib/b.ts", "export const b = 2;\n");
    expect(hook(root, "post-edit", edit(root, "src/lib/b.ts")).out).toBe("");
    expect(hook(root, "stop", payload(root, "Stop", { stop_hook_active: false })).out).toBe("");
    expect(run(["fix", root]).out).toBe("");
    expect(hook(root, "session-end", payload(root, "SessionEnd", { reason: "exit" })).code).toBe(0);
  }

  function hookSessions(root: string) {
    const store = SessionStore.open(root);
    try {
      return store.sessions().filter((s) => s.agent === "claude-code");
    } finally {
      store.close();
    }
  }

  it("a scripted Claude Code session, with no live server running", () => {
    const root = repo();
    scriptedSession(root);
    const sessions = hookSessions(root);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ externalId: "cc-session-1" });
    expect(sessions[0]!.endedAt).not.toBeNull();
  });

  it("a scripted Claude Code session through a running repomind live", async () => {
    const root = repo();
    const child = spawn(process.execPath, [TSX, CLI, "live", root, "--port", "0"], {
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    cleanups.push(() => child.kill("SIGKILL"));
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    await expect.poll(() => out, { timeout: 30_000 }).toMatch(/API http:\/\/127\.0\.0\.1:\d+/);

    scriptedSession(root);
    // The hooks went through the live process (its output is read once the sync runs yield).
    await expect.poll(() => out, { timeout: 5_000 }).toMatch(/session ended: claude-code/);
    expect(out).toMatch(/session started: claude-code/);
    expect(out).toMatch(/ERROR .*cycle/i);

    const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
    child.kill("SIGINT");
    expect(await exited).toBe(0);
    const sessions = hookSessions(root);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.endedAt).not.toBeNull();
  });

  it("hook: never fails the agent, whatever it is sent", () => {
    const root = repo();
    expect(run(["hook", "stop", root], {}, "not json")).toMatchObject({ code: 0, out: "" });
    expect(run(["hook", "session-end", root], {}, "")).toMatchObject({ code: 0, out: "" });
    expect(run(["hook", "nope"], {}, "{}").code).toBe(2);
  });
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

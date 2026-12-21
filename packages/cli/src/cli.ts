/**
 * `repomind`: the front door (RM-1810).
 *
 *   repomind init [dir]         Set the repository up for coding agents (MCP config, instructions, CI)
 *   repomind mcp [dir]          MCP server over stdio for your coding agent
 *   repomind live [dir]         Watch the repository; print structural changes as they happen
 *   repomind overview [dir]     Token-budgeted overview of the repository
 *   repomind report [dir]       What changed structurally since a session or a git ref
 *   repomind check [dir]        Import cycles and broken imports; with --base, every new problem
 *   repomind fix [dir]          The problems since a session or ref, as an instruction for an agent
 *   repomind hooks install      Claude Code hooks: sessions, and problems reported after edits (RM-1809)
 *   repomind hook <event>       What those hooks call
 */
import { createRequire } from "node:module";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { existsSync, statSync } from "node:fs";
import { EDITORS, type Editor } from "@repomind/live";
import { check, diffCommand, dupesCommand, exportCommand, fix, live, mcp, overviewCommand, report, resolveRoot } from "./commands";
import { DIFF_FORMATS, EXPORT_FORMATS, parseHide, THEMES } from "./export";
import { hookCommand, hooksCommand, readStdin } from "./hooks";
import { init } from "./init";
import { EXIT, Output, UsageError } from "./output";

const require = createRequire(import.meta.url);
export const VERSION = (require("../package.json") as { version: string }).version;

const HELP: Record<string, string> = {
  main: `repomind ${VERSION} — the exact import graph of your repository, for you and your AI agent

Usage: repomind [dir]             Open the map of a repository in your browser
       repomind <command> [dir] [options]

Commands:
  open [dir]       The same as repomind [dir]: the live map, opened in your browser
  init [dir]       Set up Claude Code, Cursor or VS Code to use RepoMind in this repository
  mcp [dir]        Run the MCP server over stdio (for Claude Code, Cursor, VS Code, …)
  live [dir]       Watch the repository: a live map in the browser, and changes as they happen
  overview [dir]   Print a token-budgeted overview of the repository
  dupes [dir]      Near-duplicate functions: the same code under different names
  export [dir]     The graph as JSON, or a diagram as SVG, PNG, Mermaid or DOT
  diff <base>      Structure changes since a git ref, as text, Markdown or JSON
  report [dir]     Problems and structural changes since the last agent session or a git ref
  check [dir]      Import cycles and broken imports; with --base, every problem a change introduced
  fix [dir]        Print the problems since the last session as a "fix this" instruction for an agent
  hooks install    Add Claude Code hooks: sessions follow Claude, problems come back after each edit

Global options:
  -h, --help       Show help (also: repomind <command> --help)
  -v, --version    Print the version
  --no-color       No colors (NO_COLOR is respected too)

Get started:
  npx repomind init            # writes .mcp.json and agent instructions
  claude mcp add repomind -- npx -y repomind mcp   # or add it to Claude Code yourself`,
  init: `Usage: repomind init [dir] [--client <names>] [--ci] [--skip-instructions] [--dry-run]

Sets the repository up for coding agents. Safe to run again: existing files are merged, never
overwritten, and other MCP servers are kept.
  --client <names>      claude, cursor, vscode or all, comma-separated. Default: claude, plus
                        cursor / vscode when .cursor/ or .vscode/ exists
  --ci                  Also add .github/workflows/repomind.yml (repomind check on pull requests)
  --skip-instructions   Don't add the RepoMind block to AGENTS.md / CLAUDE.md
  --hooks               Also add Claude Code hooks (see repomind hooks --help)
  --dry-run             Show what would change without writing anything`,
  hooks: `Usage: repomind hooks install|uninstall [dir] [--local] [--dry-run]

Adds RepoMind's hooks to .claude/settings.json (with --local, .claude/settings.local.json, which
isn't committed). Other settings and hooks are kept; running it again changes nothing.
  SessionStart / SessionEnd   open and close a RepoMind session for each Claude Code session
  PostToolUse (edits)         new errors and warnings from that edit go back to Claude to fix
  Stop                        if any remain, Claude is asked once to fix them before stopping
Hooks use a running \`repomind live\` or MCP server when there is one (fast), else analyze the
repository themselves. They never fail Claude's turn.

Cursor (1.7+): add to .cursor/hooks.json
  { "version": 1, "hooks": {
      "afterFileEdit": [{ "command": "npx -y repomind hook post-edit --agent cursor" }],
      "stop": [{ "command": "npx -y repomind hook stop --agent cursor" }] } }

Without hooks, \`repomind live\` starts a session at the first change after 5 idle minutes.`,
  hook: `Usage: repomind hook <session-start|post-edit|stop|session-end> [dir] [--agent <name>]

Called by agent hooks with the hook's JSON on stdin. Prints the agent's reply (for claude-code,
{"decision":"block","reason":…} when there is something to fix). Always exits 0.
  --agent <name>   claude-code (default), cursor, or any name for the session`,
  fix: `Usage: repomind fix [dir] [--since <session|id|git-ref>] [--max <n>] [--json]

Prints the problems introduced since the latest session (or a session id or git ref) as an exact
instruction to paste into your coding agent. Prints nothing to stdout when there are none.
  --max <n>        Problems to list (default 10)`,
  mcp: `Usage: repomind mcp [dir] [--agent <name>]

Runs the RepoMind MCP server over stdio for the repository in dir (default: the current folder).
It watches the folder for the life of the connection; each connection is a session.
  --agent <name>   Session name when the client doesn't send one`,
  open: `Usage: repomind [open] [dir] [--port <n>] [--no-open] [--editor <name>]

Analyzes the repository on your machine, opens its map in your browser, and keeps the map current
while you (or your agent) edit. Nothing leaves your machine.
  --port <n>       Default 4400; falls back to a free port
  --no-open        Print the link instead of opening a browser
  --editor <name>  Editor for "Open file" in the map: vscode (default), cursor, windsurf or zed`,
  export: `Usage: repomind export [dir] [--format json|mermaid|svg|png|dot] [--out <file>] [options]

  --format <f>     Default json, or taken from the --out file name (.json .mmd .svg .png .dot)
  --out <file>     Write to a file (needed for png). Default: print to stdout
  --focus <path>   Only a file or folder and what it is connected to
  --depth <n>      With --focus: how many steps away (1 to 5, default 1)
  --items <n>      Most boxes in a diagram (default 40; 25 for mermaid)
  --hide <list>    What to leave out, instead of tests,stories,config,packages. Any of tests,
                   stories, config, types, generated, assets, packages, type-only, or none
  --theme <t>      light (default), dark or auto; svg and png only`,
  diff: `Usage: repomind diff <base> [head] [--dir <dir>] [--format text|markdown|json] [--max-lines <n>]

Compares the structure of two git refs; head defaults to the working tree, uncommitted changes
included. Reads both from git into temporary folders: your checkout is never touched.
  --format         text (default), markdown (with a Mermaid diagram, for pull requests) or json
  --dir <dir>      The repository (default: the current folder)
  --max-lines <n>  For text (default 60)`,
  live: `Usage: repomind live [dir] [--port <n>] [--open] [--editor <name>]

Watches the repository, keeps its graph current, records structural changes, and serves them on
127.0.0.1 (token in .repomind/live.json) for local tools. Prints a link to the live map: files glow
as your agent edits them, problems get a badge with "Fix this", and a session timeline lets you
scrub and compare snapshots.
  --port <n>       Default 4400; falls back to a free port
  --open           Open the map in your browser
  --editor <name>  Editor for "Open file" in the map: vscode (default), cursor, windsurf or zed`,
  overview: `Usage: repomind overview [dir] [--budget <tokens>] [--json]

  --budget <n>     Approximate size in tokens (default 2000)
  --json           Print { text, tokens, omitted }`,
  dupes: `Usage: repomind dupes [dir] [--min-tokens <n>] [--threshold <0-1>] [--json]

Finds functions that are near-copies of each other, matched by structure (renamed variables and
changed literals still match). Tests, type declarations and generated files are left out.
  --min-tokens <n>  Ignore smaller functions (default 50)
  --threshold <x>   How alike two functions must be, 0.5 to 1 (default 0.7)
  --json            Print { groups }`,
  report: `Usage: repomind report [dir] [--since <session|id|git-ref>] [--json]

Problems to fix (each with an instruction for your agent), then structural changes in the
working tree since:
  session (default)  the start of the latest agent session recorded here
  <session id>       a specific session
  <git ref>          a commit, branch or tag (e.g. HEAD, main, HEAD~3)
  --max-lines <n>    Default 60`,
  check: `Usage: repomind check [dir] [--base <git-ref|session>] [--format text|json|github] [--max-findings <n>]

Without --base: every import cycle and import that doesn't resolve.
With --base: problems introduced since then, each with a fix — new or grown cycles and broken
imports (errors), imports against the layering and oversized files (warnings), unused new
files (notes).
Exit code 1 when errors exceed --max-findings (default 0); warnings and notes never fail.
  --format         text (default), json, or github (default when GITHUB_ACTIONS=true)`,
};

const COMMON = {
  help: { type: "boolean", short: "h" },
  "no-color": { type: "boolean" },
} as const satisfies ParseArgsConfig["options"];

function parse<O extends ParseArgsConfig["options"]>(args: string[], options: O, maxPositionals = 1) {
  try {
    const { values, positionals } = parseArgs({
      args,
      options: { ...COMMON, ...options },
      allowPositionals: true,
      strict: true,
    });
    if (positionals.length > maxPositionals)
      throw new UsageError(`unexpected argument: ${positionals[maxPositionals]}`);
    return { values, dir: positionals[0], positionals };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError((error as Error).message);
  }
}

function intOption(
  value: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new UsageError(`--${name} must be an integer from ${min} to ${max}`);
  return n;
}

function oneOf<T extends string>(value: string, name: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value))
    throw new UsageError(`--${name} must be ${allowed.slice(0, -1).join(", ")} or ${allowed.at(-1)}`);
  return value as T;
}

const isFolder = (p: string) => existsSync(p) && statSync(p).isDirectory();

/** `repomind`, `repomind ./app` and `repomind --port 5000` all mean `repomind open …`. */
function withDefaultCommand(argv: string[]): string[] {
  const first = argv[0];
  if (first === undefined) return ["open"];
  if (first in HELP && first !== "main") return argv;
  if (["-h", "--help", "help", "-v", "--version"].includes(first)) return argv;
  return first.startsWith("-") || isFolder(first) ? ["open", ...argv] : argv;
}

export async function main(argv: string[], out = new Output()): Promise<number> {
  const [command, ...rest] = withDefaultCommand(argv);
  if (command === "-h" || command === "--help" || command === "help") {
    const topic = command === "help" && rest[0] && HELP[rest[0]] ? rest[0] : "main";
    out.line(HELP[topic]);
    return EXIT.ok;
  }
  if (command === "-v" || command === "--version") {
    out.line(VERSION);
    return EXIT.ok;
  }
  const color = !rest.includes("--no-color") && out.color;
  const o = new Output(out.out, out.err, { color });
  try {
    switch (command) {
      case "init": {
        const { values, dir } = parse(rest, {
          client: { type: "string" },
          ci: { type: "boolean" },
          "skip-instructions": { type: "boolean" },
          hooks: { type: "boolean" },
          "dry-run": { type: "boolean" },
        });
        if (values.help) return (o.line(HELP.init), EXIT.ok);
        return init(
          resolveRoot(dir),
          {
            client: values.client,
            ci: values.ci ?? false,
            instructions: !values["skip-instructions"],
            dryRun: values["dry-run"] ?? false,
            hooks: values.hooks ?? false,
          },
          o,
        );
      }
      case "hooks": {
        const [action, ...more] = rest;
        const { values, dir } = parse(action === "--help" || action === "-h" ? rest : more, {
          local: { type: "boolean" },
          "dry-run": { type: "boolean" },
        });
        if (values.help || action === undefined) return (o.line(HELP.hooks), values.help ? EXIT.ok : EXIT.usage);
        return hooksCommand(resolveRoot(dir), action, { local: values.local ?? false, dryRun: values["dry-run"] ?? false }, o);
      }
      case "hook": {
        const [event, ...more] = rest;
        const { values, dir } = parse(event === "--help" || event === "-h" ? rest : more, { agent: { type: "string" } });
        if (values.help) return (o.line(HELP.hook), EXIT.ok);
        return await hookCommand(event, dir, { agent: values.agent ?? "claude-code" }, readStdin, o);
      }
      case "fix": {
        const { values, dir } = parse(rest, {
          since: { type: "string" },
          max: { type: "string" },
          json: { type: "boolean" },
        });
        if (values.help) return (o.line(HELP.fix), EXIT.ok);
        return await fix(
          resolveRoot(dir),
          { ...(values.since ? { since: values.since } : {}), json: values.json ?? false, max: intOption(values.max, "max", 10, 1, 1000) },
          o,
        );
      }
      case "mcp": {
        const { values, dir } = parse(rest, { agent: { type: "string" } });
        if (values.help) return (o.line(HELP.mcp), EXIT.ok);
        return await mcp(resolveRoot(dir), values.agent ? { agent: values.agent } : {});
      }
      case "live": {
        const { values, dir } = parse(rest, { port: { type: "string" }, open: { type: "boolean" }, editor: { type: "string" } });
        if (values.help) return (o.line(HELP.live), EXIT.ok);
        return await live(
          resolveRoot(dir),
          {
            port: intOption(values.port, "port", 4400, 0, 65535),
            open: values.open ?? false,
            ...(values.editor ? { editor: oneOf<Editor>(values.editor, "editor", EDITORS) } : {}),
          },
          o,
        );
      }
      case "open": {
        const { values, dir } = parse(rest, { port: { type: "string" }, "no-open": { type: "boolean" }, editor: { type: "string" } });
        if (values.help) return (o.line(HELP.open), EXIT.ok);
        return await live(
          resolveRoot(dir),
          {
            port: intOption(values.port, "port", 4400, 0, 65535),
            open: !values["no-open"],
            ...(values.editor ? { editor: oneOf<Editor>(values.editor, "editor", EDITORS) } : {}),
          },
          o,
        );
      }
      case "export": {
        const { values, dir } = parse(rest, {
          format: { type: "string" },
          out: { type: "string" },
          focus: { type: "string" },
          depth: { type: "string" },
          items: { type: "string" },
          hide: { type: "string" },
          theme: { type: "string" },
        });
        if (values.help) return (o.line(HELP.export), EXIT.ok);
        const ext = values.out?.match(/\.(json|mmd|svg|png|dot)$/)?.[1];
        const format = oneOf(values.format ?? (ext === "mmd" ? "mermaid" : (ext ?? "json")), "format", EXPORT_FORMATS);
        return await exportCommand(
          resolveRoot(dir),
          {
            format,
            hide: parseHide(values.hide ?? "tests,stories,config,packages"),
            theme: oneOf(values.theme ?? "light", "theme", THEMES),
            items: intOption(values.items, "items", format === "mermaid" ? 25 : 40, 1, 600),
            ...(values.out ? { out: values.out } : {}),
            ...(values.focus ? { focus: values.focus } : {}),
            ...(values.depth ? { depth: intOption(values.depth, "depth", 1, 1, 5) } : {}),
          },
          o,
        );
      }
      case "diff": {
        const { values, positionals } = parse(
          rest,
          { dir: { type: "string" }, format: { type: "string" }, "max-lines": { type: "string" } },
          2,
        );
        if (values.help) return (o.line(HELP.diff), EXIT.ok);
        const [base, head] = positionals;
        if (!base) throw new UsageError("diff needs a base git ref, e.g. repomind diff main");
        return await diffCommand(
          resolveRoot(values.dir),
          { base, ...(head ? { head } : {}) },
          { format: oneOf(values.format ?? "text", "format", DIFF_FORMATS), maxLines: intOption(values["max-lines"], "max-lines", 60, 3, 10_000) },
          o,
        );
      }
      case "overview": {
        const { values, dir } = parse(rest, { budget: { type: "string" }, json: { type: "boolean" } });
        if (values.help) return (o.line(HELP.overview), EXIT.ok);
        const budget = intOption(values.budget, "budget", 2000, 100, 50_000);
        return await overviewCommand(resolveRoot(dir), { budget, json: values.json ?? false }, o);
      }
      case "dupes": {
        const { values, dir } = parse(rest, {
          json: { type: "boolean" },
          "min-tokens": { type: "string" },
          threshold: { type: "string" },
        });
        if (values.help) return (o.line(HELP.dupes), EXIT.ok);
        const minTokens = intOption(values["min-tokens"], "min-tokens", 50, 10, 10_000);
        const threshold = values.threshold === undefined ? 0.7 : Number(values.threshold);
        if (!(threshold >= 0.5 && threshold <= 1)) throw new UsageError("--threshold must be a number from 0.5 to 1");
        return await dupesCommand(resolveRoot(dir), { json: values.json ?? false, minTokens, threshold }, o);
      }
      case "report": {
        const { values, dir } = parse(rest, {
          since: { type: "string" },
          json: { type: "boolean" },
          "max-lines": { type: "string" },
        });
        if (values.help) return (o.line(HELP.report), EXIT.ok);
        return await report(
          resolveRoot(dir),
          {
            ...(values.since ? { since: values.since } : {}),
            json: values.json ?? false,
            maxLines: intOption(values["max-lines"], "max-lines", 60, 3, 10_000),
          },
          o,
        );
      }
      case "check": {
        const { values, dir } = parse(rest, {
          base: { type: "string" },
          format: { type: "string" },
          "max-findings": { type: "string" },
        });
        if (values.help) return (o.line(HELP.check), EXIT.ok);
        const format = values.format ?? (process.env.GITHUB_ACTIONS === "true" ? "github" : "text");
        if (format !== "text" && format !== "json" && format !== "github")
          throw new UsageError("--format must be text, json or github");
        return await check(
          resolveRoot(dir),
          {
            ...(values.base ? { base: values.base } : {}),
            format,
            maxFindings: intOption(values["max-findings"], "max-findings", 0, 0, 1_000_000),
          },
          o,
        );
      }
      default:
        throw new UsageError(`unknown command "${command}". Run repomind --help.`);
    }
  } catch (error) {
    if (error instanceof UsageError) {
      o.error(error.message);
      return EXIT.usage;
    }
    o.error((error as Error).stack ?? String(error));
    return EXIT.failed;
  }
}

// Run when executed (not when imported by tests).
const entry = process.argv[1] ?? "";
if (/(?:^|[\\/])(cli\.(?:ts|js)|repomind)$/.test(entry) || entry.endsWith("/bin/repomind")) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exitCode = EXIT.failed;
    },
  );
}

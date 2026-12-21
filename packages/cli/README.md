# repomind

The exact import graph of your JavaScript/TypeScript repository, for your AI coding agent and for you.

- **For agents:** an MCP server. Before editing, your agent can ask what depends on a file, what a change would break, how two files connect, and — before it finishes — what it changed structurally, with any problems it introduced (new import cycles, broken imports, imports against the layering, oversized files, unused new files) and an instruction to fix each.
- **For you:** `npx repomind` opens a live map of the current folder (files glow as your agent edits them; problems get a badge and a "Fix this" button; a timeline scrubs the session) and prints structural changes as they happen; `repomind report` shows what changed since an agent session or a git ref; `repomind check --base` catches the problems a branch introduced, in CI.

Everything runs locally. No network calls, no telemetry. Node 22.5 or later.

## Add it to your agent

The quickest way, from the root of your repository:

```bash
npx repomind init        # .mcp.json (+ .cursor/ and .vscode/ configs if those folders exist) and agent instructions
npx repomind init --ci   # also a GitHub Actions check on pull requests
```

It merges into existing configs and never removes other servers; run it again any time. Or set it up by hand:

```bash
# Claude Code (add --scope project to share it through .mcp.json)
claude mcp add repomind -- npx -y repomind mcp
```

```json
// Cursor: .cursor/mcp.json
{ "mcpServers": { "repomind": { "command": "npx", "args": ["-y", "repomind", "mcp"] } } }
```

```json
// VS Code: .vscode/mcp.json
{ "servers": { "repomind": { "type": "stdio", "command": "npx", "args": ["-y", "repomind", "mcp"] } } }
```

The server watches the repository while the agent is connected and keeps the graph current. Tools:

| Tool                         | When the agent calls it                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `repomind_overview`          | First, to orient: layers, areas, core files, entry points, packages, cycles (≈2,000 tokens)     |
| `repomind_dependents`        | Before changing a file's exports, renaming or deleting it                                       |
| `repomind_dependencies`      | To understand a file before editing it                                                          |
| `repomind_check_change`      | Before editing shared code: blast radius, warnings, and problems already flagged on those files |
| `repomind_find`              | To locate the files that handle something                                                       |
| `repomind_path`              | To see how one file reaches another                                                             |
| `repomind_similar_functions` | Before writing a new helper: existing functions that do the same                                |
| `repomind_session_report`    | Before finishing: problems to fix, then what it changed structurally                            |

## Commands

```
repomind [dir]            Open the live map in your browser (--port, --no-open, --editor)
repomind init [dir]       Set up Claude Code / Cursor / VS Code (--client, --ci, --dry-run)
repomind mcp [dir]        MCP server over stdio
repomind dupes [dir]      Near-duplicate functions (renamed copies included)
repomind live [dir]       The live map without opening a browser, and changes as they happen (127.0.0.1)
repomind export [dir]     The graph as json, mermaid, svg, png or dot (--format, --out, --focus, --hide)
repomind diff <base>      Structure changes between two git refs, or since one (--format text|markdown|json)
repomind overview [dir]   Token-budgeted overview (--budget, --json)
repomind report [dir]     Problems and changes since the latest agent session (--since <session|id|git-ref>)
repomind check [dir]      All import cycles and broken imports; with --base <git-ref>, every new problem (--format text|json|github)
repomind fix [dir]        Problems since the latest session as a "fix this" instruction for your agent
repomind hooks install    Claude Code hooks: problems go back to Claude after each edit and before it stops
```

Exit codes: 0 success, 1 `check` errors over `--max-findings` (warnings and notes never fail), 2 usage error, 3 analysis failed.

State (sessions, snapshots) lives in `.repomind/` in your repository, which ignores itself in git.

## Hooks

```bash
npx repomind hooks install
```

Adds `SessionStart`, `PostToolUse`, `Stop` and `SessionEnd` hooks to `.claude/settings.json`. Each Claude Code session becomes a RepoMind session; an edit that introduces an import cycle, a broken import or an import against the layering comes straight back to Claude with how to fix it, and Claude is asked once to fix what remains before it stops. Hooks never fail Claude's turn. Cursor users: see `repomind hooks --help`.

## In CI

```yaml
- run: npx -y repomind check --base origin/main
```

Or use the [GitHub Action](https://github.com/SahilSahu731/repomind/tree/main/action), which also writes a diagram of the changes to the job summary.

On GitHub Actions the findings appear as annotations on the pull request.

## License

MIT. The map bundles React (MIT) and ELK (EPL-2.0); see THIRD_PARTY_NOTICES.md.

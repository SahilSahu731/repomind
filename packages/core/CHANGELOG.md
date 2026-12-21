# @repomind/core

## 0.1.0

### Minor Changes

- d3a2f69: Agent hooks: `repomind hooks install` (or `repomind init --hooks`) adds Claude Code hooks so each Claude session is a RepoMind session, new errors and warnings go back to Claude as a "fix this" instruction after the edit that caused them, and Claude is asked once to fix what remains before it stops. `repomind fix` prints the same instruction by hand, and `repomind live` infers sessions from 5-minute idle gaps when no hooks are installed. Core adds `fixPrompt`.
- d3a2f69: First release of the `repomind` CLI: one-command setup for Claude Code, Cursor and VS Code (`repomind init`), an MCP server that gives AI coding agents the exact import graph (`repomind mcp`), live structural change tracking (`repomind live`), session and git-ref reports (`repomind report`) and a check for CI (`repomind check`; with `--base`, every problem a change introduced). Agent sessions and reports flag new import cycles, broken imports, imports against the layering, oversized files and unused new files, each with an instruction to fix it. Core adds a parse cache, live graph, graph diff, token-budgeted overview, agent queries and health checks.

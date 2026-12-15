---
"repomind": minor
"@repomind/core": minor
---

First release of the `repomind` CLI: one-command setup for Claude Code, Cursor and VS Code (`repomind init`), an MCP server that gives AI coding agents the exact import graph (`repomind mcp`), live structural change tracking (`repomind live`), session and git-ref reports (`repomind report`) and a check for CI (`repomind check`; with `--base`, every problem a change introduced). Agent sessions and reports flag new import cycles, broken imports, imports against the layering, oversized files and unused new files, each with an instruction to fix it. Core adds a parse cache, live graph, graph diff, token-budgeted overview, agent queries and health checks.

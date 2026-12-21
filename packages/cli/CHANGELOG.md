# repomind

## 0.1.0

### Minor Changes

- d3a2f69: Agent hooks: `repomind hooks install` (or `repomind init --hooks`) adds Claude Code hooks so each Claude session is a RepoMind session, new errors and warnings go back to Claude as a "fix this" instruction after the edit that caused them, and Claude is asked once to fix what remains before it stops. `repomind fix` prints the same instruction by hand, and `repomind live` infers sessions from 5-minute idle gaps when no hooks are installed. Core adds `fixPrompt`.
- d3a2f69: First release of the `repomind` CLI: one-command setup for Claude Code, Cursor and VS Code (`repomind init`), an MCP server that gives AI coding agents the exact import graph (`repomind mcp`), live structural change tracking (`repomind live`), session and git-ref reports (`repomind report`) and a check for CI (`repomind check`; with `--base`, every problem a change introduced). Agent sessions and reports flag new import cycles, broken imports, imports against the layering, oversized files and unused new files, each with an instruction to fix it. Core adds a parse cache, live graph, graph diff, token-budgeted overview, agent queries and health checks.
- d3a2f69: Near-duplicate functions: sessions get a `duplicate-function` flag when the agent adds a copy of a function that already exists (renamed variables and changed literals still match), the new `repomind_similar_functions` MCP tool checks a draft against existing code before the agent writes it, and `repomind dupes` lists the copies already in a repository.
- d3a2f69: `repomind live` now serves a live map: boxes keep their places as your agent edits, touched files glow and fade, files with problems get a badge and a "Fix this" button that copies the instruction for your agent, and a session timeline scrubs and compares snapshots.
- d3a2f69: `npx repomind` opens the map of the current folder in your browser, with source peek and an "Open file" link to your editor. `repomind export` writes the graph as JSON, Mermaid, SVG, PNG or DOT. `repomind diff <base> [head]` compares the structure of two git refs as text, Markdown or JSON. First release of the layout and render packages they use.

### Patch Changes

- d321161: `renderDiffMarkdown` and `codeSpan` move from the CLI into `@repomind/render`, so the website's compare page and `repomind diff --format markdown` write the same report. The live summary line now says "1 file" and "1 cycle" in the singular.
- Updated dependencies [d321161]
- Updated dependencies [d321161]
- Updated dependencies [d3a2f69]
- Updated dependencies [d3a2f69]
- Updated dependencies [d3a2f69]
  - @repomind/render@0.1.0
  - @repomind/core@0.1.0
  - @repomind/layout@0.1.0

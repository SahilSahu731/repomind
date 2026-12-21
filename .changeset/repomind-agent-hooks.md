---
"repomind": minor
"@repomind/core": minor
---

Agent hooks: `repomind hooks install` (or `repomind init --hooks`) adds Claude Code hooks so each Claude session is a RepoMind session, new errors and warnings go back to Claude as a "fix this" instruction after the edit that caused them, and Claude is asked once to fix what remains before it stops. `repomind fix` prints the same instruction by hand, and `repomind live` infers sessions from 5-minute idle gaps when no hooks are installed. Core adds `fixPrompt`.

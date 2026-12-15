---
"repomind": minor
---

Near-duplicate functions: sessions get a `duplicate-function` flag when the agent adds a copy of a function that already exists (renamed variables and changed literals still match), the new `repomind_similar_functions` MCP tool checks a draft against existing code before the agent writes it, and `repomind dupes` lists the copies already in a repository.

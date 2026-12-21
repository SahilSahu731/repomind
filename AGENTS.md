<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Working in this repository

- Read `CONTRIBUTING.md` for the rules and `README.md` for the layout.
- Maintainers keep a planning folder, `roadmap/`, outside git. If it exists, start with `roadmap/README.md`, work on one ticket at a time, and follow `roadmap/06-engineering-standards.md`. If it doesn't, ignore it.
- Run `pnpm check` (lint, typecheck, test, build) before calling work done.
- Respect package boundaries: nothing imports from `apps/*`; browser packages (`core`, `layout`, `render`, `ui`, `viewer`) never import `@repomind/db`, `@repomind/storage`, or `@repomind/github/server`.
- The engine (`@repomind/core`) is pure and deterministic: no network, no clocks (except `analyzedAt`), no randomness. Bump `ENGINE_COMPAT` when its output changes.

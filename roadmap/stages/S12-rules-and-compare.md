# S12 · Rules and compare

> **Goal:** teams declare their architecture in `.repomind.yml` and PR maps report only **new** violations; anyone can compare the structure of two refs.
> **Estimate:** 2 weeks · **Depends on:** S11 · **Milestone:** v1.1 · **Status:** not started

## Why this stage matters

Rules turn RepoMind from "nice to look at" into "part of how we keep the codebase clean", the strongest retention there is. Compare answers "what changed between releases?"

## Exit criteria

- [ ] The rules spec in 05 §12 is fully implemented, with line-numbered config errors
- [ ] PR comments and checks show new violations; error-level violations fail the check
- [ ] The compare page works for any two refs and mirrors GitHub's `compare/a...b` URL
- [ ] The viewer shows existing violations and can generate rule YAML from a selection
- [ ] Our own monorepo has a `.repomind.yml` with the boundaries from 03 §4, and CI enforces it

## Out of scope

- `repomind check` in the CLI (S13 reuses this stage's engine code)
- VS Code diagnostics (S14)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1201 | Rules file parser and JSON Schema | feature | M | — | todo |
| RM-1202 | Rules evaluation in the engine | feature | L | RM-1201 | todo |
| RM-1203 | Rules in the hosted pipeline and PR maps | feature | M | RM-1202 | todo |
| RM-1204 | Compare page and API | feature | M | RM-1005 | todo |
| RM-1205 | Violations overlay in the viewer | feature | S | RM-1203 | todo |
| RM-1206 | Rule builder in the viewer | feature | M | RM-1205 | todo |
| RM-1207 | Rules docs and dogfooding | docs | S | RM-1203 | todo |

---

### RM-1201 · Rules file parser and JSON Schema
**Why:** a friendly, validated config with errors that point at the right line.
**Do:**
- [ ] Parse with `yaml` (keeping positions) and a zod schema for the whole of 05 §12 (`version`, `analysis`, `layers`, `layersSeverity`, `rules`, `options`).
- [ ] Errors carry a line, a column, and a plain message.
- [ ] Generate the JSON Schema and publish it at `/schema/repomind.v1.json`. Submit it to SchemaStore later.
**Done when:**
- [ ] Tests for valid files, every kind of invalid field, and unknown rule types (each with a line-numbered error)
**Refs:** 05 §12

### RM-1202 · Rules evaluation in the engine
**Why:** the logic must be identical in PRs, the CLI, and VS Code.
**Do:**
- [ ] `evaluateRules(graph, rules)` for every rule type in 05 §12: forbid, allowOnly, isolate, noCycles, maxDependents, maxDependencies, forbidPackages, and layers.
- [ ] Globs with picomatch. Type-only imports ignored unless `includeTypeOnly`.
- [ ] Stable violation keys. A `newViolations(base, head)` helper.
**Done when:**
- [ ] One fixture per rule type plus combined configs
- [ ] Evaluating 50 rules on a 20,000-file graph takes under 200 ms
**Refs:** 05 §12 · 04 §3.9

### RM-1203 · Rules in the hosted pipeline and PR maps
**Why:** rules matter most where code is reviewed.
**Do:**
- [ ] The worker reads `.repomind.yml` at the analyzed commit, evaluates it, and stores `rules_summary` on the snapshot.
- [ ] The PR review computes new violations (head versus merge base) and adds them to the comment (first section) and to the check conclusion (error → failure).
- [ ] An invalid config gives a short comment note with the line number, and no failure.
**Done when:**
- [ ] Sandbox PR scenarios: new violation (failure), existing violation untouched (no report), invalid config (note)
**Refs:** 05 §7.3 · 05 §11.3–11.4

### RM-1204 · Compare page and API
**Why:** "what changed in the architecture between v1 and v2?"
**Do:**
- [ ] `GET /api/v1/repos/{o}/{r}/compare?base=&head=`: resolve both refs, ensure both snapshots, and return the diff (or a 202 with jobs).
- [ ] `/{owner}/{repo}/compare/{base}...{head}`: the viewer in diff mode plus a change list (reuse RM-1010). Fire `map_action` for compare.
**Done when:**
- [ ] Works for tags, branches, and SHAs, including refs with slashes
- [ ] E2E test with fixtures
**Refs:** 01 §8 F9 · 05 §9.2

### RM-1205 · Violations overlay in the viewer
**Why:** see where the rules are broken today.
**Do:**
- [ ] When `rules_summary` exists: violation edges in danger style with badges (02 §9.3), a "Rules" view listing violations by rule, and each item focusing the map.
**Done when:**
- [ ] Shown correctly on a fixture repo with violations; hidden when there are no rules
**Refs:** 02 §9.3

### RM-1206 · Rule builder in the viewer
**Why:** writing globs by hand is where people give up.
**Do:**
- [ ] Select a folder → **Forbid dependencies from here to…** → pick a target folder → preview the violations live on the current snapshot → copy the YAML snippet. The same flow for "Only allow…" and "Isolate subfolders".
**Done when:**
- [ ] The generated YAML is valid (it parses with RM-1201) and its preview matches what evaluation reports
**Refs:** 01 §8 F10

### RM-1207 · Rules docs and dogfooding
**Why:** examples sell rules; using them ourselves proves them.
**Do:**
- [ ] `/-/docs/rules`: every rule type with examples (Next.js layers, monorepo package boundaries, isolated features, banned packages).
- [ ] Add our own `.repomind.yml` encoding 03 §4, and a CI step that evaluates it (a small script using `@repomind/core` until the CLI exists).
**Done when:**
- [ ] The docs are reviewed; our CI fails on a deliberate boundary violation
**Refs:** 03 §4 · 05 §12

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

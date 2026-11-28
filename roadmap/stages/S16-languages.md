# S16 · More languages

> **Goal:** Python maps with the same accuracy bar as JS/TS, support for script blocks in Vue, Svelte, and Astro components, and a data-driven choice of the next language.
> **Estimate:** 3 weeks · **Depends on:** S11 · **Milestone:** M6 · **Status:** not started

## Why this stage matters

The "Tell me when supported" clicks (05 §18) will show demand. Python is the most likely winner. Each new language must be accurate on day one, or it damages the "computed, not guessed" promise.

## Exit criteria

- [ ] The Python benchmark (10 pinned repos) shows ≥ 97% agreement with the oracle, with differences documented
- [ ] Python maps are live for public repos; Django, FastAPI, and Flask entry points are detected
- [ ] `.vue`, `.svelte`, and `.astro` script blocks are parsed and resolved; the JS/TS benchmark still passes
- [ ] The next-language decision is recorded in 11 with the demand numbers

## Out of scope

- Go and further languages (decided in RM-1607 and planned as a new stage)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1601 | Language adapter hardening and tree-sitter loading | chore | M | — | todo |
| RM-1602 | Python import extraction | feature | M | RM-1601 | todo |
| RM-1603 | Python resolution | feature | L | RM-1602 | todo |
| RM-1604 | Python entry points and frameworks | feature | M | RM-1603 | todo |
| RM-1605 | Python accuracy benchmark | feature | M | RM-1604 | todo |
| RM-1606 | Vue, Svelte, and Astro script blocks | feature | M | — | todo |
| RM-1607 | Next-language decision and Go spike | spike | S | RM-1605 | todo |

---

### RM-1601 · Language adapter hardening and tree-sitter loading
**Why:** adding a language should mean writing one adapter, nothing more.
**Do:**
- [ ] Review the `LanguageAdapter` interface (05 §3.1) against Python's needs. Add `web-tree-sitter` with lazily loaded WASM grammars (bundled with core, loaded only when the language is present).
- [ ] Make sure mixed-language repos produce one graph with per-language stats.
**Done when:**
- [ ] A JS-only analysis doesn't load any WASM (measured)
- [ ] The adapter docs are in `packages/core/docs/adding-a-language.md`
**Refs:** 05 §3.1 · ADR-017

### RM-1602 · Python import extraction
**Why:** capture every Python import form.
**Do:**
- [ ] With tree-sitter-python, extract:
  - `import a.b`, `import a as b`;
  - `from a import b`, `from . import x`, `from ..pkg import y`, `from a import *`;
  - `__import__("x")` and `importlib.import_module("x")` with literals as dynamic imports (diagnostic otherwise);
  - imports inside `if TYPE_CHECKING:` flagged `TYPE_ONLY`;
  - conditional and try/except imports, recorded normally.
- [ ] Handle parse errors gracefully.
**Done when:**
- [ ] One test per syntax form
**Refs:** 05 §3.5 (pattern)

### RM-1603 · Python resolution
**Why:** turning `from app.models import User` into a file is the hard part.
**Do:**
- [ ] Find the source roots:
  - the repo root;
  - `src/` layouts;
  - `pyproject.toml` settings (`[tool.setuptools] package-dir`, `packages`, Poetry `packages`);
  - `setup.cfg`.
- [ ] Resolve modules to `x.py` or `x/__init__.py` (and namespace packages without `__init__`). Handle relative imports by package depth.
- [ ] Classify the stdlib from an embedded module list for Python 3.9–3.13. Turn third-party imports into external packages, mapping import names to distribution names where known (`yaml` → `PyYAML`, best effort).
**Done when:**
- [ ] Fixtures pass: src layout, flat layout, namespace packages, relative imports, a monorepo with several pyprojects, and a stdlib/third-party mix
**Refs:** ADR-017

### RM-1604 · Python entry points and frameworks
**Why:** "where does it start?" for Python apps.
**Do:**
- [ ] Detect `[project.scripts]` and console scripts, `if __name__ == "__main__"` files, `manage.py`, Django `urls.py` and settings, FastAPI and Flask app modules (files that create `FastAPI()` or `Flask(__name__)`), and `__main__.py`.
- [ ] Classify Python tests: `test_*.py`, `*_test.py`, `tests/`, and `conftest.py`.
**Done when:**
- [ ] Fixtures for Django, FastAPI, Flask, and a CLI package
**Refs:** 05 §3.8 (pattern)

### RM-1605 · Python accuracy benchmark
**Why:** the same promise, measured the same way.
**Do:**
- [ ] 10 pinned Python repos (Django app, FastAPI service, library with a src layout, CLI, monorepo, data-science project with notebooks excluded, and others). Use `grimp` (the import-graph library behind import-linter) as the oracle. Add golden summaries.
**Done when:**
- [ ] Agreement ≥ 97% with documented differences; the benchmark runs nightly
**Refs:** 06 §9

### RM-1606 · Vue, Svelte, and Astro script blocks
**Why:** many JS repos are Vue, Svelte, or Astro, and we currently miss their imports.
**Do:**
- [ ] Extract `<script>` and `<script setup>` blocks (and Astro frontmatter `---` blocks) with a small, safe tag scanner. Parse them with oxc using the right language (`lang="ts"`). Map line numbers back to the original file. Resolve `.vue`, `.svelte`, and `.astro` imports.
- [ ] Entry points: Astro `src/pages/**/*.astro`, Nuxt `pages/`, and SvelteKit `src/routes/**/+page.svelte` and `+layout.*`.
**Done when:**
- [ ] Fixtures for each framework; the JS/TS benchmark is unchanged; compat is bumped
**Refs:** 01 §13

### RM-1607 · Next-language decision and Go spike
**Why:** let demand, not guesses, choose.
**Do:**
- [ ] Count the `language_requested` events by language, and check the GitHub language mix of repos that hit "unsupported".
- [ ] Spike Go (`go.mod` module paths make resolution straightforward) for a day.
- [ ] Record the decision in 11 and plan the next stage.
**Done when:**
- [ ] A decision entry exists with the numbers
**Refs:** 05 §18 · ADR-017

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

# 10 · Risks, open questions, and the parking lot

## 1. Risk register

Review this table in the first weekly review of every stage.

| # | Risk | Likelihood | Impact | Mitigation | Watch for |
|---|---|---|---|---|---|
| R1 | **Accuracy problems** (aliases, monorepos, generated code) make maps wrong, and trust is lost | Medium | High | Oracle benchmark (RM-0211), fixtures for every case, `analysis.aliases`, diagnostics shown in the viewer, "report a wrong edge" button, compat bumps | Wrong-edge reports per week; benchmark agreement < 99% |
| R2 | **A competitor adds accurate parsing** (GitDiagram, GitHub itself) | Medium | Medium | Win on distribution loops (PR maps, embeds, MCP), quality, and openness; keep shipping | Competitor announcements |
| R3 | **Big repos are slow or fail**, including the famous ones people try first | High | High | Precompute featured repos with higher limits; CLI for the rest; perf budgets in CI | Too-large rate on popular repos; p90 analysis time |
| R4 | **The launch spike overwhelms the worker** | Medium | Medium | Precompute, CDN caching, rate limits, a second worker for launch week (08 §12) | Queue wait during launch |
| R5 | **GitHub rate limits or terms** limit how many repos we can fetch | Low–medium | High | Use git smart HTTP and codeload (no REST quota), ETags, our own installation token, backoff; read GitHub's terms on automated access before launch (RM-1102) | 403/429 counts |
| R6 | **PR comments feel noisy**, so repos turn them off or uninstall | Medium | High | `on_change` by default, compact comment, no re-posts, easy settings | Opt-out rate > 10%; uninstalls |
| R7 | **People try it once and never come back** | High | High | The retention loop is part of v1.0 (PR maps, embeds); measure W2; follow and digest in v1.4 | W2 retention < 15% |
| R8 | **Solo-founder overload and distraction** | High | High | One stage at a time, the parking lot, weekly review, cut scope instead of extending stages | A stage over its estimate by 50% |
| R9 | **Security incident** (token leak, injection in PR comments) | Low | Very high | 07 controls, review checklist, kill switches, least privilege | Sentry, secret-scanning alerts |
| R10 | **Infrastructure costs jump** after going viral | Low–medium | Medium | Immutable CDN caching, limits, budget alarms (08 §10) | Monthly cost > $100 |
| R11 | **Platform plan limits** (Vercel Hobby non-commercial use, Supabase free pausing) | Medium | Medium | Supabase Pro from launch; Vercel Pro before any revenue | Plan notices |
| R12 | **Names taken** (domain, npm `repomind` or `@repomind`, GitHub org) | Medium | Low | Check in RM-0002; fallback names ready | — |
| R13 | **Someone hosts a clone of our open-source code** | Low | Low–medium | Licensing choice (ADR-012); the hosted service, data, and brand are the real moat | Clones appearing |
| R14 | **Library churn** (Next.js 16, oxc, the MCP SDK) breaks builds | Medium | Low | Lockfile, Renovate with CI, check docs at implementation time | Failing update PRs |
| R15 | **Legal requests** (takedowns, privacy) | Low | Low | Takedown process (07 §5.2), clear privacy policy | Emails |

## 2. Open questions

| # | Question | Decide by | Default if undecided |
|---|---|---|---|
| Q1 | Final domain? (`repomind.dev` is a placeholder) | RM-0002 | Pick the best available `.dev` / `.app` / `.io` |
| Q2 | Is the npm name `repomind` and the scope `@repomind` available? | RM-0002 | `@repomind-dev/*` scope and the `repomind-cli` package |
| Q3 | Move the repo to a GitHub organization? | RM-0002 | Yes: create org `repomind` (or a close name) and transfer before open-sourcing |
| Q4 | Licenses: MIT for packages, AGPL-3.0 for apps? (ADR-012) | RM-1101 | Proposed as written; confirm before open-sourcing |
| Q5 | Is GitHub's reserved-name list enough to keep `/api`, `/explore`, `/login`… safe? | RM-0007 | Move anything unsafe under `/-/` |
| Q6 | Does R2 serve stored `Content-Encoding: gzip` correctly through the custom domain? | RM-0406 | Store plain JSON and let the edge compress |
| Q7 | Analytics provider (PostHog) confirmed after checking its cookieless mode and the EU rules? | RM-0614 | PostHog cookieless |
| Q8 | Python before or after the extensions? | After launch, by demand data | After (current order) |
| Q9 | Pricing and payment provider | S17 | — |
| Q10 | Keep the name "RepoMind" now that there's no AI? | RM-0002 | Keep it: "mind map of a repo" still fits |

When a question is answered, write the answer here with the date, and add a decision to [11-decisions.md](11-decisions.md) if it was a real choice.

## 3. Parking lot

Ideas we like but are **not doing now**. Add new ones at the bottom with a date and where they came from. An idea leaves the parking lot only in a weekly review, when the current stage's exit criteria would fail without it, or when its "revisit when" condition is met.

| Idea | From | Revisit when |
|---|---|---|
| Symbol-level graph (which exports are used, and by whom) | Planning, 2026-11 | After v1.5 and if users ask |
| Architecture time-lapse (scrub through history) | Earlier idea | After compare (S12) is used weekly |
| "Repo Wrapped": year-in-review of a repo's structure | Earlier idea | Start in October for a December launch |
| Opt-in AI explanations using the user's own API key | Earlier idea | Only if many users ask; never in the core path |
| GitLab and Bitbucket support | Planning | 1,000+ requests or a paying customer |
| JetBrains plugin | Planning | VS Code extension has 2,000+ installs |
| Owner pages (`/-/owners/{owner}`) listing a user's or org's repos | Planning | Explore gets heavy use |
| Organization-wide rules and dashboards | Planning | S17 team plan |
| Slack and Discord digest instead of email | Planning | Digest open rate is good and teams ask |
| Docs-site plugins (Docusaurus, Nextra, Starlight) to embed maps | Planning | Embed adoption > 500 repos |
| Monorepo package-level view (packages as nodes) | Planning | Many monorepo users; may become a viewer mode |
| Shareable "health card" images (cycles, hotspots) | Planning | After launch, if shares are a top loop |
| Automated data export for users | Privacy | First real request volume |
| Dead-code report ("files nothing imports") as its own feature | Planning | After launch; orphans already exist as a flag |
| Language: Go, Rust, Java, Kotlin, Ruby, PHP | Planning | After Python, by demand clicks |
| `.vue` / `.svelte` / `.astro` script blocks | Planning | In S16, or earlier if demand is high |
| WebGL renderer for huge "show everything" views | Planning | Users regularly hit the 600-node cap |
| A public API with keys for third-party tools | Planning | Requests from tool builders |
| Self-hosted Docker image for companies | Planning | Paid-team demand |

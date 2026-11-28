# S00 · Groundwork

> **Goal:** save the old work, claim the names, remove everything from the old product that we are not keeping, and prove the three riskiest technical bets before building on them.
> **Estimate:** 3–4 days · **Depends on:** — · **Milestone:** — · **Status:** next

## Why this stage matters

The repository has about 100 uncommitted changes and many features we no longer want (AI reports, credits, payments, a demo). Moving files around on top of that would be risky and confusing. Three bets (oxc for parsing, git smart HTTP for refs, GitHub-style URLs) shape everything after this; a day of checking each one now can save weeks later.

## Exit criteria

- [ ] `main` is clean, and the old state is saved under the tag `legacy-v0`
- [ ] Domain, npm names, and the GitHub org are decided and claimed (or fallbacks are written into the docs)
- [ ] AI, credits, payments, demo, and old pipeline code are gone; the site still builds and runs
- [ ] Build artifacts are untracked, and the old standards file is replaced
- [ ] Three spike reports are written, and ADR-003, ADR-018, and 05 §10.2 are updated with what we learned

## Out of scope

- Moving to the monorepo (S01)
- Any new feature work

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0001 | Save the current state as `legacy-v0` | chore | S | — | todo |
| RM-0002 | Claim names and accounts | chore | S | — | todo |
| RM-0003 | Remove retired features | chore | M | RM-0001 | todo |
| RM-0004 | Repo hygiene | chore | S | RM-0001 | todo |
| RM-0005 | Spike: oxc parser and resolver on real repos | spike | M | — | todo |
| RM-0006 | Spike: GitHub access without API quota | spike | S | — | todo |
| RM-0007 | Spike: routes, reserved names, and URL collisions | spike | S | — | todo |

RM-0002, RM-0005, RM-0006, and RM-0007 can run in parallel with the others.

---

### RM-0001 · Save the current state as `legacy-v0`
**Why:** nothing in the old product should be lost before we start deleting and moving files.
**Do:**
- [ ] Review `git status` and `git diff`. Make sure no secrets are staged (`.env.local` must stay ignored).
- [ ] Commit all current work (including the new landing and login pages) on `main`, with a message like `Save state before rebuild`.
- [ ] Tag the commit `legacy-v0` and push the branch and the tag.
**Done when:**
- [ ] `git status` is clean
- [ ] Tag `legacy-v0` is visible on GitHub
**Refs:** 03 §10

### RM-0002 · Claim names and accounts
**Why:** names appear in URLs, packages, and stores. Changing them later is painful.
**Do:**
- [ ] Pick and buy the domain (answers 10 §2 Q1); move DNS to Cloudflare.
- [ ] Check npm: `npm view repomind` and the `@repomind` org. Create the npm org, or choose the fallback (Q2).
- [ ] Create the GitHub organization (Q3). The repo transfer happens in RM-1101.
- [ ] Reserve social handles (X, Bluesky) and create the store accounts: Chrome Web Store (one-time fee), Firefox AMO, and a VS Code Marketplace publisher.
- [ ] Turn on 2FA everywhere and record each account in the private ops note (08 §2).
- [ ] If anything differs from the docs (for example the domain), search and replace it in `roadmap/`.
- [ ] Decide Q10 (keep the name).
**Done when:**
- [ ] Q1, Q2, Q3, and Q10 are answered in 10 §2 with dates
- [ ] Every account in 08 §2 that exists so far has 2FA
**Refs:** 10 §2 · 08 §2

### RM-0003 · Remove retired features
**Why:** dead features slow every later change and confuse AI agents reading the code.
**Do:**
- [ ] Delete what 03 §10 marks **Delete**:
  - AI: `ai.ts`, `services/analyzer.ts`, `contributionScore.ts`, `api/ext/chat`, `api/ext/compare`;
  - credits and payments: `creditBalance.ts`, `razorpay.ts`, `config/plans.ts`, `validations/payment.ts`, `api/user/balance`, the billing page;
  - the demo: `(demo)`, `components/demo`, `lib/demo`;
  - old UI: old landing sections, `components/report`, `components/workspace`;
  - the extension API: `api/ext/*`, `extensionAuth.ts`.
- [ ] Also delete the old AI-based analysis pipeline: `src/worker.ts`, `queue.ts`, `queueConnection.ts`, `redis.ts`, `services/processAnalysisJob.ts`, `parser.ts`, `graphBuilder.ts`, `entryDetector.ts`, `techDetector.ts`, `cloner.ts`, and the routes that use them (`api/repos/*`, `api/jobs/*`, `api/user/overview`, the old dashboard pages). Later tickets read ideas from the `legacy-v0` tag (RM-0504 reuses the cloner's safety checks).
- [ ] **Keep** the sign-in code (`auth.ts`, `github/*`, `secretBox.ts`, `supabaseDb.ts`, the login page) working against the legacy database. It is ported in S07 and S10.
- [ ] Remove the env vars these used (05 §19, "Removed") from `.env.example` and `env.ts`. Remove unused dependencies (`@anthropic-ai/sdk`, `razorpay`, `bullmq`, `ioredis`, and any that are now unused).
- [ ] Replace the home page with a simple placeholder ("RepoMind is being rebuilt") that links to GitHub. Fix nav and footer links.
**Done when:**
- [ ] A case-insensitive search of `src/` for `gemini`, `razorpay`, `credit`, `demo`, and `bullmq` finds nothing (docs excepted)
- [ ] `lint`, `typecheck`, `test`, and `build` pass
- [ ] `pnpm dev` (or `npm run dev` before S01) shows the placeholder, login, and legal pages without errors
**Refs:** 03 §10 · 05 §19 · ADR-001 · ADR-016

### RM-0004 · Repo hygiene
**Why:** build outputs in git cause noisy diffs, and the old standards no longer match the plan.
**Do:**
- [ ] Untrack `extension/dist`, `extension/dist-dev`, `extension/repomind-extension.zip`, and `tsconfig.tsbuildinfo`. Add `dist/`, `dist-dev/`, `*.tsbuildinfo`, `.turbo/`, and `*.zip` to `.gitignore`.
- [ ] Delete `tailwind.config.js` (Tailwind v4 doesn't use it). Check the build still styles correctly.
- [ ] Delete `STANDARDS.md`. Add one line to the root `README.md`: "Engineering standards: roadmap/06-engineering-standards.md".
- [ ] Update the root `AGENTS.md`: keep the Next.js 16 warning and add "Start with `roadmap/README.md`; work on one ticket at a time."
- [ ] Shorten the root `README.md` to what RepoMind is becoming, with a link to `roadmap/`.
**Done when:**
- [ ] `git ls-files | grep -E "(^|/)dist(-dev)?/|tsbuildinfo|\.zip$"` prints nothing
- [ ] The build still passes
**Refs:** 06 · 07 T18

### RM-0005 · Spike: oxc parser and resolver on real repos
**Why:** the whole engine depends on oxc being fast and accurate enough. Prove it before S02.
**Do:**
- [ ] On a scratch branch, write a script that, for 5 repos (a Next.js App Router app, a Vite React app, a pnpm monorepo whose packages point `main` to `dist/`, a CommonJS Node CLI, and a TypeScript library with `paths` aliases):
  - extracts imports with `oxc-parser`;
  - resolves them with `oxc-resolver` and the rules in 05 §3.6;
  - compares the results with `ts.resolveModuleName`.
- [ ] Measure files per second, peak memory, and the agreement percentage.
- [ ] Write down the exact result shapes of the installed versions (module record fields, type-only flags, dynamic import spans).
**Done when:**
- [ ] `roadmap/spikes/RM-0005-oxc.md` exists with versions, numbers, API notes, failures, and a recommendation
- [ ] ADR-003 status is updated (Accepted, or a new proposal)
- [ ] Any change to 05 §3.5–3.6 is made
**Refs:** 05 §3.5–3.6 · ADR-003

### RM-0006 · Spike: GitHub access without API quota
**Why:** ref resolution happens on almost every request. It must be fast and must not use the REST quota.
**Do:**
- [ ] Implement a scratch `lsRefs()` using git protocol v2 over `fetch` (05 §10.3).
- [ ] Test it on 10 repos, including huge ones (`vercel/next.js`, `microsoft/vscode`): HEAD symref, branch and tag prefixes, refs that contain slashes, and a private repo with an installation token.
- [ ] Time codeload tarball downloads for small, medium, and large repos, and note any throttling.
- [ ] Confirm an installation token can read public repo metadata, and that conditional requests (`If-None-Match`) returning 304 don't reduce `x-ratelimit-remaining`.
**Done when:**
- [ ] `roadmap/spikes/RM-0006-github-access.md` exists with response sizes, timings, and gotchas
- [ ] ADR-018 is updated
**Refs:** 04 §3.4 · 05 §10.3 · ADR-018

### RM-0007 · Spike: routes, reserved names, and URL collisions
**Why:** the URL swap only works if our pages never hide a real `owner/repo`.
**Do:**
- [ ] Check which of our single-segment names (`explore`, `login`, `dashboard`, `settings`, `pricing`, `about`, `api`) are reserved by GitHub, and so can never be a user or org name.
- [ ] In a scratch Next.js 16 app, confirm that:
  - static `app/explore/page.tsx` and dynamic `app/[owner]/[repo]/page.tsx` coexist;
  - a `app/-/docs/[...slug]` folder works;
  - `app/[owner]/[repo]/embed.svg/route.ts` works;
  - `/tree/[...rest]` catch-all routes receive slashes correctly.
**Done when:**
- [ ] `roadmap/spikes/RM-0007-routes.md` exists
- [ ] 05 §10.1–10.2 hold the final route list
- [ ] 10 §2 Q5 is answered
**Refs:** 05 §10 · ADR-015

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

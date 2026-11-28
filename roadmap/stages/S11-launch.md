# S11 · Launch v1.0

> **Goal:** open-source the repository, harden everything, run a short PR-map beta, and launch publicly, with the retention loop already working.
> **Estimate:** 1 week of work, plus a 2-week PR-map beta that runs in parallel · **Depends on:** S08, S09, S10 · **Milestone:** M3 · **Status:** not started

## Why this stage matters

Launch traffic comes once. Everything that brings people back (PR maps, embeds) must be ready, and nothing embarrassing (security holes, a backed-up queue) can happen in front of everyone.

## Exit criteria

- [ ] The repository is public under the confirmed licenses, with CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, templates, and 10 good first issues
- [ ] The security review (RM-1102) found no open high or critical issues
- [ ] Load test passed: cached pages and embeds hold up under launch-like load; the queue drains within the targets
- [ ] The 08 §12 launch-week checklist is complete
- [ ] The PR-map beta ran with 10 maintainers for 2 weeks, and the top issues are fixed
- [ ] Launch posts are live (09 §4), and the day-7 review is written below

## Out of scope

- New features. Only fixes and polish here.

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1101 | Open-source readiness | chore | M | — | todo |
| RM-1102 | Security review | chore | M | — | todo |
| RM-1103 | Load test and tuning | chore | M | — | todo |
| RM-1104 | Operations readiness | chore | M | RM-1103 | todo |
| RM-1105 | Featured content and launch assets | chore | M | — | todo |
| RM-1106 | PR-map beta with 10 maintainers | chore | M | — | todo |
| RM-1107 | Launch posts and submissions | chore | S | RM-1105 | todo |
| RM-1108 | Launch day and day-7 review | chore | M | all above | todo |

Start RM-1106 first: its 2-week clock runs while the other tickets are done.

---

### RM-1101 · Open-source readiness
**Why:** a clean, welcoming repo turns visitors into stars and contributors.
**Do:**
- [ ] Confirm ADR-012 (licenses) and add `LICENSE` files (MIT at the root and in `packages/*`; AGPL-3.0 in `apps/web` and `apps/worker`, if confirmed). Add license fields to each `package.json`.
- [ ] Publish `CONTRIBUTING.md` (from RM-0110), `CODE_OF_CONDUCT.md` (Contributor Covenant), and `SECURITY.md` (07 §8). Check the issue and PR templates.
- [ ] Write 10 `good first issue`s with clear steps (framework entry rules, resolution fixtures, accessibility fixes).
- [ ] README: a GIF of the map, our own embed and badges, a quick start, links to the docs and the benchmark.
- [ ] Transfer the repo to the org (RM-0002). Remove history only if a secret was ever committed; scan with `gitleaks` first.
- [ ] Make the repo public.
**Done when:**
- [ ] The repo is public; a `gitleaks` scan of the full history is clean; the license is detected by GitHub
**Refs:** 09 §8 · ADR-012 · 07 §8

### RM-1102 · Security review
**Why:** we handle hostile code, tokens, and write access to strangers' PRs.
**Do:**
- [ ] Walk through every threat in 07 §3 and confirm its control exists, with a test or a manual check written next to it in the PR.
- [ ] `pnpm audit` and a license check. Rotate every production secret created during development.
- [ ] Read GitHub's terms on automated access and API use; adjust anything that might conflict (risk R5).
- [ ] Check CSP and security headers on production with a scanner (for example Mozilla Observatory).
**Done when:**
- [ ] No open high or critical findings; the findings list is attached to the PR
**Refs:** 07 · 10 §1 R5, R9

### RM-1103 · Load test and tuning
**Why:** know the limits before launch day finds them.
**Do:**
- [ ] A k6 script against a production-like preview:
  - map page and graph loads of featured repos (CDN), ramping to 50 requests per second;
  - embed requests at 20 per second;
  - 5 new analyses per minute for 30 minutes.
- [ ] Measure CDN hit rates, function durations, queue wait p90, and worker CPU and memory. Tune the cache headers, worker concurrency, and limits.
**Done when:**
- [ ] Targets: map pages p95 < 1 s server time; embeds p95 < 300 ms; queue wait p90 < 60 s for priority 100 at the tested load
**Refs:** 04 §8 · 06 §10

### RM-1104 · Operations readiness
**Why:** when it breaks, there's a plan, and you're not guessing.
**Do:**
- [ ] Alerts from 08 §5 are configured and each one is tested at least once.
- [ ] Runbooks in 08 §7 are walked through on staging (worker down, bad engine release rollback, kill switches).
- [ ] Backup restore drill done (08 §8); fill in the drill table.
- [ ] Second worker VPS prepared (same compose file, stopped).
- [ ] Status page live.
**Done when:**
- [ ] Every item in the 08 §12 checklist is ticked
**Refs:** 08 §5 · 08 §7 · 08 §8 · 08 §12

### RM-1105 · Featured content and launch assets
**Why:** launch posts link to maps, so they must be perfect.
**Do:**
- [ ] Precompute 200+ featured repos and check them by eye; fix or remove broken ones.
- [ ] Pick the hero repo for the landing page.
- [ ] Prepare 10 "inside famous repos" images (PNG exports) with one interesting fact each.
- [ ] Record a 60-second demo video: URL swap → explore → PR comment → embed.
**Done when:**
- [ ] The assets are in a shared folder and linked from the PR
**Refs:** 09 §4 · 09 §6

### RM-1106 · PR-map beta with 10 maintainers
**Why:** PR comments go into other people's workflows; get it right with friends first.
**Do:**
- [ ] Recruit 10 maintainers of active JS/TS repos (public or private). Help them install the app. Ask for feedback after a week and after two weeks (useful? noisy? confusing?).
- [ ] Watch the opt-out rate, comment edit loops, and failures. Fix the top issues.
**Done when:**
- [ ] 10 repos ran PR maps for 2 weeks; at least 50 PR reviews posted; the feedback summary is written below
**Refs:** 09 §3 · 10 §1 R6

### RM-1107 · Launch posts and submissions
**Why:** be ready to post the moment the launch window opens.
**Do:**
- [ ] Final Show HN text (from 09 §4.2), the X/Bluesky thread, Reddit posts adapted to each community's rules, the blog post, and newsletter submissions (09 §4.3). Schedule the Product Hunt launch for T+14.
**Done when:**
- [ ] Every post is drafted and reviewed, and the submission list is ticked
**Refs:** 09 §4

### RM-1108 · Launch day and day-7 review
**Why:** launch, watch, respond, learn.
**Do:**
- [ ] Follow the 09 §4.1 timeline. Watch the dashboards and alerts. Answer comments. Hotfix small issues. Start the second worker the day before.
- [ ] On day 7, write the review below: numbers against 01 §11, what worked, what broke, and the proposed order of S12–S16 based on the data. Update the board in `stages/README.md`.
**Done when:**
- [ ] The review is written and the board is updated
**Refs:** 09 §4 · 01 §11

---

## PR-map beta feedback (fill in at RM-1106)

## Launch review, day 7 (fill in at RM-1108)

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

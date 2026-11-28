# S10 · GitHub App and PR maps

> **Goal:** in any repo with the RepoMind app installed, every pull request gets one sticky architecture comment, a check run, and a link to an interactive diff. Private repos are included.
> **Estimate:** 2 weeks · **Depends on:** S05, S07 · **Milestone:** — · **Status:** not started

## Why this stage matters

This is the retention loop (01 §7). People who get a useful comment on every PR come back without thinking about it, and their teammates see RepoMind too.

## Exit criteria

- [ ] On the sandbox org's test repos, PR opened or updated → comment and check within 2 minutes p90 (repos ≤ 5,000 source files)
- [ ] One sticky comment per PR, edited on each push; never re-posted after a user deletes it
- [ ] Settings (comments off / on change / always; check runs; drafts) work and take effect on the next push
- [ ] Private repo maps and PR diffs are visible only to signed-in users with repo access
- [ ] Uninstall or repo removal deletes private data within 24 hours
- [ ] Webhook security tests (bad signature, replay, malformed body) pass; the kill switch stops all GitHub writes

## Out of scope

- Rules in PR comments (S12). The comment template already has the section, hidden when empty.
- Compare page (S12)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1001 | GitHub App configuration (dev and prod) | chore | S | RM-0002 | todo |
| RM-1002 | Webhook endpoint and event handlers | feature | M | RM-1001, RM-0405 | todo |
| RM-1003 | Installation flow and connected repos | feature | M | RM-1002, RM-0703 | todo |
| RM-1004 | Private repositories end to end | feature | L | RM-1003, RM-0506 | todo |
| RM-1005 | Diff engine | feature | M | RM-0210 | todo |
| RM-1006 | PR review job | feature | L | RM-1005, RM-1007, RM-1008 | todo |
| RM-1007 | PR comment renderer | feature | M | RM-1005, RM-0304 | todo |
| RM-1008 | Check runs | feature | S | RM-1002 | todo |
| RM-1009 | Repository settings | feature | M | RM-1003 | todo |
| RM-1010 | PR diff page | feature | M | RM-1005, RM-0606 | todo |
| RM-1011 | Uninstall and data purge | feature | S | RM-1004 | todo |
| RM-1012 | Limits, backoff, and the write kill switch | feature | S | RM-1006 | todo |
| RM-1013 | End-to-end PR smoke test on a sandbox org | chore | M | RM-1006, RM-1009 | todo |

---

### RM-1001 · GitHub App configuration (dev and prod)
**Why:** permissions and events decide what we can do, and what people will trust.
**Do:**
- [ ] Configure "RepoMind" and "RepoMind Dev" exactly as in 05 §11.1 (least privilege). Set the user-token expiry and the setup URL.
- [ ] Update `scripts/bootstrap-github-env.mjs` to write the new env names (05 §19).
- [ ] Install the production app on our own org, and record `GITHUB_PUBLIC_INSTALLATION_ID`.
- [ ] Document private-key rotation in 08 §7.11.
**Done when:**
- [ ] Both apps exist with the documented settings; screenshots are in the PR
**Refs:** 05 §11.1 · 07 §4.4

### RM-1002 · Webhook endpoint and event handlers
**Why:** GitHub tells us about installs, pushes, and PRs.
**Do:**
- [ ] `POST /api/github/webhook`:
  - read the raw body; verify the HMAC with a constant-time compare;
  - insert into `webhook_deliveries` (a duplicate means ack and stop);
  - route by event and action;
  - respond within 1 s, with all heavy work done by jobs.
- [ ] Handlers from 05 §11.2: installation, installation_repositories, push (default branch → snapshot at priority 60, which reuses S09's refresh), pull_request (→ `pr_review`), and repository (renamed, transferred, privatized, publicized, deleted).
- [ ] Use smee.io for local development (08 §1).
**Done when:**
- [ ] Tests with recorded payloads for each event
- [ ] Bad signature → 401; replay → no duplicate jobs; a malformed body is handled safely
**Refs:** 04 §3.7 · 05 §11.2 · 07 T10

### RM-1003 · Installation flow and connected repos
**Why:** turn a signed-in user into a connected one.
**Do:**
- [ ] `/api/github/install/start` creates a signed state (user id, nonce, 10-minute expiry) and redirects to GitHub. `/api/github/install/callback` verifies the state belongs to the session, verifies the user can access the installation (user token), upserts it, links the user, and syncs repositories. Reuse the ideas from the legacy `installState.ts`.
- [ ] Dashboard: list installations and their repos (`GET /api/v1/me/installations`) with links to each map. The "Install GitHub App" call to action fires `install_cta_clicked`; the server fires `app_installed`.
- [ ] On the map page, add a banner for maintainers: "Get this map on every pull request" → install.
**Done when:**
- [ ] A test of the full flow with a mocked GitHub
- [ ] CSRF test: a state from another session is rejected (07 T11)
**Refs:** 04 §4.5 · 07 T11

### RM-1004 · Private repositories end to end
**Why:** most real work happens in private repos.
**Do:**
- [ ] Pipeline: an installation token per job (scoped to the repo), the API tarball, `lsRefs` with basic auth, and artifacts in the private bucket.
- [ ] Access checks: the private map, PR diff, and API endpoints require a session, and GitHub must confirm the user can read the repo (cache for 10 minutes). Private graphs are served only through 60-second signed URLs. No CDN caching. No source peek.
- [ ] The "private repo" message on the map page offers **Install the app** when the user has no access.
**Done when:**
- [ ] Tests:
  - a non-member gets `FORBIDDEN`, and nothing leaks in errors or metadata;
  - a member sees the map;
  - a signed URL expires
**Refs:** 04 §3.10 · 05 §8 · 07 T12

### RM-1005 · Diff engine
**Why:** "what did this PR change in the structure?" is the whole comment.
**Do:**
- [ ] `diffGraphs(base, head)` in core, exactly as in 05 §3.10: files, edges (type-only flagged), packages, cycles (keyed), fan-in jumps, and areas. Accept `changedFiles` and compute `impact` (no type-only edges).
**Done when:**
- [ ] Fixture pairs cover each change type, including a renamed file (shown as removed plus added), a grown cycle, and a monorepo area
- [ ] A 20,000-file diff takes under 300 ms
**Refs:** 05 §3.10 · 04 §3.8

### RM-1006 · PR review job
**Why:** the pipeline that ties it all together.
**Do:**
- [ ] The `pr_review` handler, following 05 §7.3:
  - load the settings; start the check;
  - get the merge base and the changed files;
  - ensure both snapshots (inline if they are missing);
  - diff and impact;
  - decide whether to comment;
  - create or update the sticky comment (respecting `deleted_by_user`);
  - complete the check;
  - record `pr_reviews`.
- [ ] One-time explanation comments for too-large and unsupported repos. Fire `pr_review_posted`.
**Done when:**
- [ ] Integration tests with a mocked GitHub cover: first push, second push (edit), no changes, comment deleted by user, drafts, comments off
**Refs:** 05 §7.3 · 04 §4.3 · 07 T16

### RM-1007 · PR comment renderer
**Why:** the comment must be short, useful, and impossible to inject into.
**Do:**
- [ ] Render Markdown from a `GraphDiff` plus impact, per 05 §11.3:
  - summary line and impact line;
  - Mermaid of the touched areas (≤ 25 nodes);
  - change tables (≤ 10 rows each, with "…and N more");
  - footer with links carrying `?ref=pr`;
  - variants: no changes, too large, unsupported, failed.
- [ ] `mdCode()` escaping for every path (07 §4.3). Total length ≤ 60,000 characters.
**Done when:**
- [ ] Snapshot tests for every variant
- [ ] Hostile names (`@everyone`, `](javascript:…)`, backticks, HTML) render as literal code
- [ ] The Mermaid block parses
**Refs:** 05 §11.3 · 02 §12 · 07 T9

### RM-1008 · Check runs
**Why:** a visible status on every PR, even when we don't comment.
**Do:**
- [ ] Create the check run at the start of a review (`in_progress`) and complete it with the title, summary, and conclusion per 05 §11.4. Honor the `check_runs` setting.
**Done when:**
- [ ] Tests for each conclusion path, including failure handling (the check is marked `neutral` with an error note when the review fails)
**Refs:** 05 §11.4

### RM-1009 · Repository settings
**Why:** maintainers decide how loud we are.
**Do:**
- [ ] Migration for the `repo_settings`, `pr_reviews`, and `pr_comments` tables (05 §5).
- [ ] `PUT /api/v1/repos/{owner}/{repo}/settings`. It requires a user with admin or maintain permission on the repo (checked with GitHub using their token) and writes an audit log entry.
- [ ] Dashboard UI: per-repo toggles (PR comments: off / on change / always; check runs; include drafts).
**Done when:**
- [ ] Tests: a non-admin gets `FORBIDDEN`; the change takes effect on the next review
**Refs:** 01 §8 F7 · 05 §5 · 05 §9.2

### RM-1010 · PR diff page
**Why:** the comment links to the full picture.
**Do:**
- [ ] `/{owner}/{repo}/pull/{number}`: load the latest `pr_reviews` row for the PR plus both snapshots, and show the viewer in diff mode (05 §4.1). Touched areas are expanded; added items are green, removed items faded, changed files amber (02 §9.3).
- [ ] A left panel lists the changes; clicking one focuses it.
- [ ] Private repos follow the RM-1004 access rules.
**Done when:**
- [ ] E2E test on fixture data
- [ ] Works when only the head snapshot is ready (it shows "base still analyzing" and updates)
**Refs:** 02 §10.5 · 05 §4.1

### RM-1011 · Uninstall and data purge
**Why:** when access ends, private data must go.
**Do:**
- [ ] The `installation_purge` handler:
  - for every private repo only reachable through that installation, delete its artifacts, snapshots, PR rows, and settings;
  - unlink users;
  - write an audit log entry.
- [ ] It is triggered by `installation.deleted` and by `installation_repositories.removed` (for the removed repos).
**Done when:**
- [ ] An integration test shows nothing private remains after the purge; public repos are untouched
**Refs:** 05 §5.1 · 07 §5.2

### RM-1012 · Limits, backoff, and the write kill switch
**Why:** a bug or an abuse case must never spam thousands of PRs.
**Do:**
- [ ] A per-installation daily cap on PR reviews (05 §9.6). When it is hit, skip with a reason and complete the check as neutral.
- [ ] Respect GitHub's secondary rate limits (`retry-after`, exponential backoff).
- [ ] `PR_COMMENTS_ENABLED=false` stops every comment and check write.
**Done when:**
- [ ] Tests cover the cap, the backoff, and the kill switch
**Refs:** 07 T16 · 05 §19

### RM-1013 · End-to-end PR smoke test on a sandbox org
**Why:** prove it against the real GitHub before real users rely on it.
**Do:**
- [ ] A sandbox org with three test repos (small Next.js, pnpm monorepo, CommonJS library) and the dev app installed.
- [ ] A script that opens PRs (a new dependency, a new cycle, no structural change, a draft), pushes updates, deletes our comment, changes settings, and uninstalls, checking the results through the API.
- [ ] Write the run as a manual runbook in 08 too.
**Done when:**
- [ ] Every scenario behaves as specified; the run log is attached to the PR
**Refs:** 04 §4.3 · 08 §7.6

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

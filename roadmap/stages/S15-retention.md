# S15 · Retention features

> **Goal:** give signed-in users reasons to come back every week: follow repos, a weekly structure digest, tours, and "what changed since your last visit".
> **Estimate:** 2 weeks · **Depends on:** S11 · **Milestone:** v1.4 · **Status:** not started

## Why this stage matters

PR maps keep maintainers. Explorers need their own reason to return. These features turn one-time visitors into weekly readers, and tours turn them into people who share.

## Exit criteria

- [ ] Follow and unfollow from any map; followed repos are listed in the dashboard
- [ ] The weekly digest sends reliably (no duplicates, nothing sent when nothing changed) with working one-click unsubscribe
- [ ] Tours can be created, edited, shared, and viewed by anyone with the link
- [ ] The "changed since your last visit" banner works for returning visitors
- [ ] A W2 retention comparison (before and after) is written in the stage retro

## Out of scope

- Slack or Discord digests (parking lot)
- Team-level notifications (S17)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-1501 | Follow repositories | feature | S | — | todo |
| RM-1502 | Notification preferences and unsubscribe | feature | S | RM-1501 | todo |
| RM-1503 | Weekly digest | feature | L | RM-1502, RM-1005 | todo |
| RM-1504 | Tours | feature | L | — | todo |
| RM-1505 | "What changed since your last visit" | feature | S | RM-1005 | todo |
| RM-1506 | Retention review and experiments | chore | S | RM-1501–RM-1505 | todo |

---

### RM-1501 · Follow repositories
**Why:** the simplest signal of interest, and what the digest is built on.
**Do:**
- [ ] Migration for the `follows` table (05 §5). `PUT` and `DELETE /api/v1/repos/{o}/{r}/follow`.
- [ ] A **Follow** button in the map's top bar (signed-out users are asked to sign in and then come back). A list in the dashboard. Fire `follow_added`.
**Done when:**
- [ ] API and UI tests; it works for public repos and for private repos the user can access
**Refs:** 05 §5 · 05 §9.2 · 01 §8 F15

### RM-1502 · Notification preferences and unsubscribe
**Why:** email must be wanted, and easy to stop.
**Do:**
- [ ] Migration for `notification_prefs` (05 §5). `GET` and `PUT /api/v1/me/notifications`. A section in Settings (weekly digest on or off; email override).
- [ ] `GET /api/v1/unsubscribe?token=` with one click, plus `List-Unsubscribe` support (05 §17).
**Done when:**
- [ ] The unsubscribe link works while signed out; tokens can't be guessed
**Refs:** 05 §5 · 05 §17

### RM-1503 · Weekly digest
**Why:** a weekly reason to look again.
**Do:**
- [ ] Migration for `email_log`.
- [ ] A scheduler job every Monday at 08:00 UTC that enqueues `digest` per user (05 §17).
- [ ] The handler: per followed repo, diff the snapshot from the last digest with the current default-branch snapshot (ensuring both); keep the notable changes; render the HTML and text email (simple, on-token); send with Resend; record in `email_log` first for idempotency. Skip users with nothing notable.
- [ ] Set up SPF, DKIM, and DMARC for the sending domain. Fire `digest_sent`.
**Done when:**
- [ ] Integration tests: nothing changed → no email; changes → one email; re-running the job → no duplicate
- [ ] A real email renders well in Gmail and Apple Mail
**Refs:** 04 §3.13 · 05 §17

### RM-1504 · Tours
**Why:** guided walkthroughs for onboarding docs and blog posts, which spread the product.
**Do:**
- [ ] Migration for `tours`. The API in 05 §9.2.
- [ ] In the viewer: **Create tour**, then add steps (each a focus, an optional path, the expanded folders, and a note of up to 500 characters), reorder them, pin to a commit or "latest", and choose unlisted or public.
- [ ] Tour page `/{owner}/{repo}/tours/{slug}` with step-by-step playback, keyboard arrows, and a shareable link (`?ref=tour`). Fire `tour_created`.
**Done when:**
- [ ] E2E test: create → share → open signed out → play every step
- [ ] Notes are rendered as plain text (no HTML)
**Refs:** 01 §8 F16 · 05 §5

### RM-1505 · "What changed since your last visit"
**Why:** a returning visitor sees new information at once.
**Do:**
- [ ] Remember the last seen SHA per repo in `localStorage`. On a return visit with a newer snapshot, show a dismissible banner: "Since your last visit: 2 new cycles, 14 files added", with a link to the compare view.
**Done when:**
- [ ] A unit test of the banner logic; no banner on a first visit or when nothing changed
**Refs:** 01 §8 F9

### RM-1506 · Retention review and experiments
**Why:** check that these features move the numbers.
**Do:**
- [ ] Compare W2 retention and weekly active users for the 4 weeks before and after the release. Run one experiment (for example, the follow prompt after 2 map views). Write the results in the retro below.
**Done when:**
- [ ] The comparison and the experiment result are written down
**Refs:** 01 §11 · 09 §9

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:
- Retention before / after:

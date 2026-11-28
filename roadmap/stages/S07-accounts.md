# S07 · Accounts

> **Goal:** GitHub sign-in on the new schema, protected account pages, a first dashboard, settings, and account deletion. The legacy database code is removed.
> **Estimate:** 3–4 days · **Depends on:** S04 (can run alongside S06) · **Milestone:** — · **Status:** not started

## Why this stage matters

Accounts are needed for installing the GitHub App (S10), and later for follows and tours. They must be simple, secure, and never in the way of viewing public maps.

## Exit criteria

- [ ] Sign-in and sign-out work on production with the GitHub App's OAuth credentials; users are stored in the new `users` table
- [ ] Tokens are encrypted at rest, and refresh works after the 8-hour expiry
- [ ] `/dashboard` and `/settings` require sign-in; map pages never do
- [ ] Account deletion works end to end (sign out → `user_purge` job → rows gone after the grace period, or immediately in a test)
- [ ] No code uses the legacy database or its env vars any more

## Out of scope

- Installations and connected repos (S10). The dashboard shows an empty state with the install call to action.
- Follows, tours, and notification settings (S15)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0701 | Sign-in on the new schema | feature | M | RM-0402 | todo |
| RM-0702 | Login page | feature | S | RM-0601, RM-0701 | todo |
| RM-0703 | Route protection and authorization helpers | feature | S | RM-0701 | todo |
| RM-0704 | Dashboard v1 | feature | S | RM-0703 | todo |
| RM-0705 | Settings and account deletion | feature | M | RM-0703, RM-0405 | todo |
| RM-0706 | Account menu in the header | feature | S | RM-0701 | todo |

---

### RM-0701 · Sign-in on the new schema
**Why:** move auth off the legacy database with no change for users.
**Do:**
- [ ] Port the NextAuth v4 config to `apps/web/src/lib/auth/`:
  - GitHub provider with the App's OAuth client;
  - JWT sessions carrying the `users.id` and GitHub id;
  - on sign-in, upsert `users` and store the tokens encrypted with `secretBox` in `user_github_tokens`.
- [ ] Token refresh on use, when expired (keep the logic from the legacy `refreshGitHubUserAccessToken`). Keep the `callbackUrl` safety tests.
- [ ] Delete the legacy DB code that only auth used (`supabaseDb.ts`, the auth parts of `github/db.ts`, `localWorkspaceDb.ts`, `localFileLock.ts`). Remove `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (05 §19).
- [ ] Fire the `signed_up` and `signed_in` events.
**Done when:**
- [ ] Integration tests cover the upsert (new and returning user), encryption round trip, refresh, and a rejected unsafe `callbackUrl`
- [ ] A search for `supabase-js` and legacy table names in `apps/` finds nothing
**Refs:** 04 §3.10 · 05 §5 · ADR-008 · 07 T13–T14

### RM-0702 · Login page
**Why:** one calm, clear screen with one button.
**Do:**
- [ ] Restyle the existing login page with `@repomind/ui` tokens per 02 §10.5: serif headline, one card with **Continue with GitHub**, plain error messages for each NextAuth error, and the fine print with links to `/-/terms` and `/-/privacy`. No demo links.
**Done when:**
- [ ] Every error code shows the right message
- [ ] Both themes, phone width, and axe are checked
**Refs:** 02 §10.5 · 02 §13

### RM-0703 · Route protection and authorization helpers
**Why:** protect account pages and every user-specific API, consistently.
**Do:**
- [ ] `proxy.ts` guards `/dashboard`, `/settings`, and private `/-/` routes (redirecting to `/login?callbackUrl=…`). Keep the legacy-cookie cleanup.
- [ ] Server helpers: `requireUser()` for pages and routes, and `getOptionalUser()`. Every user-specific API route calls `requireUser()` itself (07 §4.5).
**Done when:**
- [ ] Tests:
  - signed-out access to protected pages redirects;
  - protected API calls return `UNAUTHORIZED`;
  - map pages never redirect
**Refs:** 04 §3.10 · 07 §4.5

### RM-0704 · Dashboard v1
**Why:** a home for signed-in users; it becomes useful in S10 and S15.
**Do:**
- [ ] `/dashboard`: a greeting, recently viewed maps (stored client-side in `localStorage`), an "Install the GitHub App to get a map on every PR" card (wired in RM-1003), and empty states (02 §8).
**Done when:**
- [ ] Renders correctly with and without history, in both themes and at phone width
**Refs:** 02 §10.5 · 01 §8 F5

### RM-0705 · Settings and account deletion
**Why:** users must be able to leave, and their data must really go.
**Do:**
- [ ] `/settings`: the profile from GitHub (read-only), sign out, and **Delete account** (a dialog that requires typing `delete`).
- [ ] `DELETE /api/v1/me`:
  - sets `deleted_at`;
  - signs out;
  - writes an audit log entry;
  - enqueues `user_purge` with `run_after` 30 days later.
- [ ] The `user_purge` worker handler removes the user and everything that cascades from it (tokens, links, follows, tours). It is idempotent.
- [ ] Fire `account_deleted`.
**Done when:**
- [ ] An integration test with `run_after` set to now shows every user row is gone
- [ ] Signing in again after deletion creates a fresh account
**Refs:** 05 §5.1 · 07 §5.2

### RM-0706 · Account menu in the header
**Why:** a consistent signed-in state everywhere.
**Do:**
- [ ] In the top bar: **Sign in** when signed out. When signed in, an avatar menu with Dashboard, Settings, and Sign out. Keyboard accessible; Escape closes it.
**Done when:**
- [ ] Works on the map, marketing, and account pages, including at phone width
**Refs:** 02 §8

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:

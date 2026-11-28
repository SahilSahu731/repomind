# 07 · Security and privacy

RepoMind downloads code written by strangers, renders text from it, holds GitHub tokens, and posts into people's pull requests. Each of those is a way to get hurt. This file lists the risks and the controls that must exist before launch.

## 1. Principles

1. **Treat every repository as hostile input.** Its files, names, sizes, and config can be crafted to attack us.
2. **Never execute it.** Read files only (ADR-013).
3. **Least privilege.** The GitHub App asks only for what it uses. Tokens are short-lived. Every service key is scoped (the web app's R2 key is read-only).
4. **Store as little as possible.** Graphs, not code. No tokens in logs. Private data is deleted when access ends.
5. **Escape on output, validate on input.**
6. **Make the safe way the easy way:** shared helpers for escaping, signature checks, and env validation.

## 2. What we protect and where trust changes

| Asset | Why it matters |
|---|---|
| GitHub App private key | Can mint installation tokens for every installed repo |
| User access and refresh tokens | Can act as the user on GitHub (within granted scopes) |
| Private repository graphs | File paths and structure of private code |
| Session secret and encryption key | Can forge sessions and decrypt tokens |
| Our PR comments and checks | A compromised pipeline could post spam into thousands of repos |
| Published npm packages and extensions | Run on users' machines |
| Infrastructure accounts | Vercel, Supabase, Cloudflare, Hetzner, npm, GitHub, stores |

```mermaid
flowchart LR
  Internet(["Internet / visitors"]) -->|untrusted| Web
  GitHub(["GitHub webhooks"]) -->|signed| Web
  Repo(["Repository contents"]) -->|hostile| Worker
  Web --> DB[("Postgres")]
  Worker --> DB
  Worker --> R2[("R2")]
  Users(["Developer machines"]) -->|run our packages| Local["CLI / MCP / VS Code"]
```

## 3. Threats and controls

| # | Threat | Control | Ticket |
|---|---|---|---|
| T1 | **Tar bomb or huge repo** exhausts disk or memory | Byte cap while downloading (200 MB), file count and size caps while extracting, child-process memory limit, 180 s kill, per-job temp dir deleted in `finally` | RM-0504, RM-0505 |
| T2 | **Path traversal** in tar entries (`../../etc`, absolute paths) | Strict tar filter (05 §7.4); extract only under the job dir; reject links and devices | RM-0504 |
| T3 | **Symlink tricks** point the analyzer outside the repo | Links are never extracted; discovery doesn't follow symlinks; the resolver rejects results outside the root | RM-0202, RM-0504 |
| T4 | **Parser abuse** (pathological files) | Per-file size limit, total time budget, analysis in a killable child process | RM-0205, RM-0505 |
| T5 | **Code execution** through build scripts, configs, or git hooks | We download tarballs (no git hooks); we never run `npm install`, never `require()` repo files, never evaluate configs (`next.config.js`, `vite.config.ts` are parsed only) | All engine and worker work |
| T6 | **SSRF**: tricking the server into fetching internal URLs | Users only provide `owner/repo` and refs, validated by regex; the server builds every URL itself from fixed GitHub hosts; there is no endpoint that fetches a user-provided URL | RM-0603 |
| T7 | **XSS through file names** (for example `<img onerror>.ts`) in the viewer | React escapes text; no `dangerouslySetInnerHTML` with repo data; the source peek uses a highlighter that outputs escaped text; CSP | RM-0606, RM-0608 |
| T8 | **Script injection through SVG** (embeds, exports) | The renderer escapes all text, never emits `<script>`, `foreignObject`, event attributes, or external refs; responses carry `CSP: default-src 'none'; style-src 'unsafe-inline'` and `nosniff` | RM-0303, RM-0901 |
| T9 | **Markdown and Mermaid injection** in PR comments: fake links, `@mentions` pinging people, broken layout, HTML | Paths always in backticks with backticks escaped; no raw HTML from repo data; Mermaid labels quoted and entity-escaped; a length cap | RM-1007, RM-0304 |
| T10 | **Forged webhooks** | HMAC-SHA256 over the raw body with a constant-time compare; reject missing or invalid signatures; delivery-id dedupe | RM-1002 |
| T11 | **Install-flow CSRF** (linking someone else's installation to your account) | Signed, expiring state bound to the session; verify with GitHub that the user can access the installation | RM-1003 |
| T12 | **Unauthorized access to private maps** | Every private read checks the session and confirms repo access with GitHub (cached 10 min); private artifacts are only reachable through 60 s signed URLs; no CDN caching of private responses | RM-1004 |
| T13 | **Token theft from the database** | User tokens are encrypted with AES-256-GCM (`SERVER_ENCRYPTION_KEY`); installation tokens are never stored (minted per job, 1 h lifetime); the App private key lives only in env vars | RM-0701, RM-1001 |
| T14 | **Session hijack** | httpOnly, Secure, SameSite=Lax cookies; NextAuth CSRF; short JWT lifetime with rotation | RM-0701 |
| T15 | **Abuse**: mass analysis, scraping, resource burn | Rate limits (05 §9.5), bots can't start analyses, a deny list (`repositories.blocked_reason`), Cloudflare rules if needed | RM-0603, RM-1103 |
| T16 | **PR spam** if our pipeline is compromised or buggy | One sticky comment per PR, never re-posted after a user deletes it; per-installation daily caps; a kill switch env var `PR_COMMENTS_ENABLED=false` | RM-1006, RM-1012 |
| T17 | **Supply chain**: malicious dependency or hijacked publish | Locked deps, Renovate with review, `pnpm audit` in CI, npm trusted publishing with provenance (no long-lived npm tokens), 2FA on every account, store accounts with 2FA | RM-0108, RM-1301 |
| T18 | **Secrets leaked in git** | GitHub secret scanning and push protection on; `.env*` ignored (except `.env.example`); rotation runbook (08 §7.11) | RM-0004, RM-0108 |
| T19 | **Worker host compromise** | SSH keys only, no root login, firewall (only SSH in), automatic security updates, a non-root container with read-only root FS except `WORK_DIR`, no secrets on disk except the env file (mode 600) | RM-0509 |
| T20 | **Local tools hurting the user's machine** | The CLI server binds to `127.0.0.1` only; no network calls; no writes outside temp dirs and explicitly requested output files | RM-1302 |
| T21 | **Extension overreach** | Minimal permissions; does nothing on private repo pages; no analytics; no remote code | RM-1401 |

## 4. Controls by area

### 4.1 Fetching and extracting repositories
- Build URLs only from validated `owner`, `repo`, and `sha` values.
- Stream to disk with a byte counter; abort past the limit.
- Extract with the `tar` package in strict mode with the filter in 05 §7.4. Never shell out.
- Each job gets its own directory under `WORK_DIR`. Delete it in `finally`, and sweep leftovers on worker start.

### 4.2 Analysis sandbox
- Run in a child process with `--max-old-space-size`, a hard timeout, and SIGKILL.
- The child gets no secrets in its environment: spawn it with an explicit, minimal `env`.
- The child writes its result to a file in the job dir; the parent validates it with `validateGraph` before upload.

### 4.3 Rendering repo-controlled text

| Output | Rule | Helper |
|---|---|---|
| React | Plain text nodes only | — |
| SVG | XML-escape `& < > " '`; strip control characters | `escapeXml()` in `@repomind/render` |
| Markdown (comments, emails) | Wrap in backticks; escape backticks; no HTML; truncate | `mdCode()` |
| Mermaid | Quote labels; entity-escape everything outside a safe set | `mermaidLabel()` |
| Email HTML | HTML-escape; the template engine escapes by default | — |
| Logs | Log paths only for public repos; truncate to 300 characters | — |

### 4.4 GitHub App and tokens
- Installation tokens are requested per job, with only the permissions needed and only the repo in question (`repository_ids`). They are never stored.
- Rotate the App private key yearly or after any suspected exposure (08 §7.11). GitHub allows two active keys, so rotation has no downtime.
- User tokens are decrypted only in server code that needs them. Refresh happens on use.

### 4.5 Web app
- CSP from `next.config.ts`, plus:
  - `connect-src` for the CDN, `raw.githubusercontent.com`, PostHog, and Sentry;
  - `img-src` for GitHub avatars;
  - `frame-ancestors 'none'`.
- All API input goes through zod. Unknown fields are rejected.
- Authorization is checked in the route handler, not only in `proxy.ts`.
- Health and status responses contain no secrets or internal hostnames.

### 4.6 Infrastructure and accounts
- Every account (GitHub, Vercel, Supabase, Cloudflare, Hetzner, npm, Chrome Web Store, Firefox AMO, VS Code Marketplace, Upstash, Sentry, PostHog, Resend, domain registrar) uses 2FA and is listed in the private ops notes (08 §2).
- Production and development use separate projects, keys, and GitHub Apps.
- Service keys are scoped: the R2 key for web is read-only, and the database role for analytics views is read-only.

## 5. Privacy

### 5.1 What we store

| Data | Source | Why | Where | Who can see it |
|---|---|---|---|---|
| GitHub user id, login, name, avatar URL | GitHub sign-in | Account | Postgres | The user; us |
| Email address | GitHub (if shared) | Digest emails only | Postgres | The user; us |
| Encrypted GitHub tokens | Sign-in | Act for the user (access checks) | Postgres (encrypted) | Server only |
| Installations and their repositories | GitHub App | PR maps, private access | Postgres | Installation members; us |
| Public repo metadata and graphs (paths, imports) | GitHub (public) | Maps | Postgres + public R2 | Everyone (it is public data) |
| Private repo graphs | GitHub App | Private maps and PR maps | Private R2 | People with repo access |
| Follows, tours, settings | The user | Features | Postgres | The user; tours as they choose |
| Analytics events | Our pages | Improve the product | PostHog | Us |
| Error reports | Our code | Fix bugs | Sentry | Us |
| **Source code** | — | — | **Not stored.** Downloaded to temp, deleted after analysis | — |

### 5.2 Rules
- **No source code at rest.** Source peek is fetched by the user's browser from GitHub (public repos only).
- **Private repos:** graphs live only in the private bucket and are deleted within 24 hours of uninstall or repo removal. Analytics events never name private repos or paths.
- **Analytics:** anonymous visitors are tracked without cookies; signed-in users are identified by an internal id. No session replay. No third-party ad trackers.
- **No selling or sharing of data.** Subprocessors are listed in the privacy policy: Vercel, Supabase, Cloudflare, Hetzner, Upstash, Sentry, PostHog, Resend, and GitHub.
- **User rights:**
  - delete account from Settings (immediate sign-out, purge within 30 days);
  - export your data on request by email (an automated export is in the parking lot);
  - unsubscribe in one click.
- **Not for children under 13** (GitHub's own minimum).
- **Takedowns:** a public repo owner can ask us to remove their maps. We set `blocked_reason` and delete the artifacts.

## 6. Retention

The schedule is in 05 §5.1. Summary:
- graphs: the last 5 per repo plus pinned ones;
- jobs and webhook deliveries: 30 days;
- audit log: 1 year;
- deleted users: purged in 30 days;
- private data after uninstall: deleted within 24 hours;
- backups: 14 days (08 §8).

## 7. Incident response

1. **Detect:** an alert, a user report, a GitHub notice, or a secret-scanning alert.
2. **Contain** (within 1 hour):
   - rotate the affected secrets (08 §7.11);
   - disable the affected feature with its kill switch (`PR_COMMENTS_ENABLED`, `ANALYSIS_ENABLED`);
   - block abusive IPs or repos.
3. **Assess:** what data and which users are affected. Use logs, the audit log, and Sentry.
4. **Fix and verify:** patch, deploy, and add a test that would have caught it.
5. **Notify:** affected users within 72 hours if personal data was exposed, with a plain explanation; GitHub if App credentials were involved; a public post-mortem for anything user-visible.
6. **Learn:** a short write-up in `roadmap/incidents/YYYY-MM-DD-title.md` (create the folder on first use), plus new tickets.

## 8. Vulnerability disclosure

`SECURITY.md` (RM-1101) says:
- report privately to a security email address, or through GitHub's private vulnerability reporting;
- we reply within 3 business days;
- please don't test against other users' data;
- we credit reporters who want credit.

There is no bug bounty at launch.

## 9. Security checklist for risky PRs

Use this when a PR touches auth, webhooks, the install flow, repo fetching or extraction, rendering of repo text, tokens, or storage permissions:

- [ ] All input validated (zod), including path params and headers we rely on
- [ ] Repo-controlled text escaped with the shared helpers (§4.3)
- [ ] No new URL built from user input except validated owner, repo, and ref
- [ ] Authorization checked in the handler (not only in `proxy.ts`)
- [ ] No secrets or tokens logged, returned, or sent to analytics
- [ ] Limits and timeouts on anything that reads external data
- [ ] Failure path tested (invalid signature, oversized input, missing access)
- [ ] Kill switch or rate limit considered for anything that writes to GitHub

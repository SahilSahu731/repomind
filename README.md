# RepoMind

RepoMind analyzes public GitHub repositories and turns their structure, dependencies, entry points, technology choices, and contribution signals into a navigable engineering report.

## Local development

1. Use Node.js 22 and install the locked dependencies with `npm ci`.
2. Copy `.env.example` to `.env.local` on a fresh checkout. For sign-in, set your GitHub credentials and generate independent random values for `NEXTAUTH_SECRET` and `SERVER_ENCRYPTION_KEY`.
3. Run `npm run dev` and open `http://localhost:3000`. The default development settings store data in `.repomind/` and process analysis jobs inline. The public demo also works with the example settings.

## Try the public demo

Open `/demo` to explore RepoMind without signing in or spending credits. Choose Northstar Storefront or Fieldnotes, inspect the dependency map, search and read source snippets, follow the reading checklist, and download a Markdown report. The demo uses curated fictional fixtures in `src/lib/demo/projects.ts`; it does not clone repositories, call the analysis API, or create an account. `/demo?project=fieldnotes` opens the second example directly.

## GitHub sign-in setup

Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from the same GitHub OAuth App or GitHub App. Configure its authorization callback as `<NEXTAUTH_URL>/api/auth/callback/github` (for local development: `http://localhost:3000/api/auth/callback/github`). Open the app using the configured origin so its OAuth state cookie is available on the callback. GitHub App installation credentials are needed separately for connected repository access; they are not required to explore the demo. See [GitHub’s callback URL documentation](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-user-authorization-callback-url).

## Browser extension

RepoMind includes a Manifest V3 Chrome extension in `extension/`. Install its dependencies with `npm ci --prefix extension`. Build it with `npm run extension:build`, or run `npm run extension:dev` alongside the local website for watch-mode development. Load `extension/dist` for production or `extension/dist-dev` for localhost testing from Chrome's **Load unpacked** screen.

The extension uses a short-lived encrypted bearer token issued after website sign-in. Set a dedicated `EXTENSION_TOKEN_SECRET` and add the exact published extension origin to `EXTENSION_ALLOWED_ORIGINS` before deploying. See `extension/README.md` for the complete build, load, and smoke-test workflow.

## Production architecture

Deploy the following together.

- Build the Next.js web application with `npm run build` and run it with `npm start`.
- Apply `supabase/schema.sql` to the Supabase project before starting the web and worker processes. Existing deployments need the updated schema for job creation, cancellation, report storage, and credit deductions.
- Run `NODE_ENV=production npm run worker` as a separate long-running process. Set `ANALYSIS_EXECUTION_MODE=bullmq` and point both processes at the same TCP Redis instance and Supabase database. They also need the same GitHub App credentials and server encryption key for connected repositories.
- Give the worker Git, outbound network access, and writable temporary storage. Set `GEMINI_API_KEY` to enable AI-generated explanations. Repository analysis can also generate a report from the source structure alone.

Upstash is also optional for the first release. Without it, RepoMind applies a bounded in-memory rate limiter suitable for one application instance. Configure Upstash before adding multiple web instances because memory limits are not shared across processes.

## Security and operations

- Never expose `NEXTAUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, Redis credentials, Gemini keys, or Sentry credentials to client code.
- Set `NEXTAUTH_URL` and `NEXT_PUBLIC_SITE_URL` to the canonical HTTPS origin.
- Set `EXTENSION_ALLOWED_ORIGINS` to exact comma-separated extension origins. Wildcards are not accepted.
- API requests use Upstash when configured and otherwise fall back to per-instance memory limits.
- Sentry error monitoring is enabled only in production when its DSNs are configured. Default personal-information collection and session replay are disabled.
- The application intentionally contains no placeholder analytics collector. Add a reviewed, consent-aware analytics provider only when there is a real measurement requirement.

## Release checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run extension:build
npm run extension:verify
npm audit --omit=dev
```

After deployment, open `/status` to check database connectivity and the worker heartbeat. Test GitHub sign-in, a complete repository analysis, credit deduction, report persistence, invalid-repository handling, and the published extension against your deployment.

> **Legacy — not used by the new code.** This is the schema of the pre-rebuild app (tag `legacy-v0`).
> The new schema lives in [`packages/db`](../../packages/db) as Drizzle migrations; apply it with
> `pnpm --filter @repomind/db migrate` (see [packages/db/README.md](../../packages/db/README.md)).
> Kept only until the old sign-in code is ported in S07 (RM-0402).

# Supabase setup

RepoMind authenticates users through GitHub and NextAuth. Supabase stores their workspace data, GitHub identities and installation records.

## Create the schema

Open **SQL Editor** in the destination Supabase project and run [schema.sql](./schema.sql). Rerun the full script when updating an existing project so its tables, indexes and database functions match the application.

## Configure the server

Set the following variables in the root `.env.local` or deployment environment. The service-role key belongs on the server.

```dotenv
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
WORKSPACE_DATABASE_MODE=supabase
```

Restart the application and check the database probe on `/status`. Development uses the file-backed workspace by default. Set the database mode after importing any local data you want to keep using.

## Migrate a local workspace

Run the migration from the repository root with the destination Supabase URL and service-role key configured. The source is `.repomind/workspace.json` together with `.repomind/github.json` when present. Keep these files together. Let local analyses finish and pause source writes during the final copy so the files describe the same point in time. The migration copies job records. An active worker's queue and running jobs belong to its original environment.

```bash
npm run supabase:migrate-local
```

The preflight reads the destination schema and checks the local foreign keys and GitHub account mappings. Review the displayed destination, table counts and any ownership conflicts. The script matches existing accounts by GitHub's immutable user ID, including older workspaces that used the numeric GitHub ID as their user ID. Reports and installation memberships follow the existing destination account, which keeps its balance and plan. Legacy password users have UUIDs and need manual ownership reconciliation before their reports can appear after GitHub sign-in.

```bash
npm run supabase:migrate-local -- --apply
```

The migration writes users, GitHub identity links, installations, memberships, repository access records and webhook delivery history before importing repositories, jobs and reports. It upserts in batches using each table's key. If a request fails partway, fix the reported issue and rerun the same snapshot. Apply mode can update matching workspace records. Keep a backup of any existing destination workspace you want to preserve.

Users sign in with GitHub on the destination to create credentials encrypted with its server key. The migration transfers only identity metadata and preserves any credentials already stored on the destination. Legacy password hashes stay in local storage. For new private analyses, the destination GitHub App must have access to the repository. Connect its installation from the workspace if the deployment uses a different App.

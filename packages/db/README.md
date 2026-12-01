# @repomind/db

Drizzle schema, migrations, typed data access, and the Postgres job queue (05 §5–6). Server-only: the
entry point imports `server-only`, so run consumers with the `react-server` condition (Next.js does this
for you; the worker passes `--conditions=react-server`).

## Connections

```ts
import { createDb } from "@repomind/db";

const { db, sql, close } = createDb({ url: process.env.DATABASE_URL!, mode: "pooled" }); // web (Supabase pooler, :6543)
const worker = createDb({ url: process.env.DATABASE_DIRECT_URL!, mode: "direct" }); // worker, migrations, LISTEN
```

Pooled mode disables prepared statements (transaction pooling can't keep them) and uses one connection
per serverless instance. Use direct mode for anything that needs a session: `LISTEN`, advisory locks,
migrations.

## Migrations

```bash
# Change src/schema, then generate SQL and review it by hand:
pnpm --filter @repomind/db generate --name <what_changed>
# Apply (always the direct URL, never the pooler):
DATABASE_DIRECT_URL=postgres://repomind:repomind@localhost:5432/repomind pnpm db:migrate
```

Hand-written migrations (RLS, triggers) live next to the generated ones and are listed in
`migrations/meta/_journal.json`.

## Tests

Unit tests run with `pnpm test`. The integration tests in `test/*.int.test.ts` need Postgres:

```bash
docker compose -f docker-compose.dev.yml up -d   # from the repo root
pnpm test:integration                            # sets TEST_DATABASE_URL for the compose stack
```

Each test file gets its own database, cloned from a migrated template. Without `TEST_DATABASE_URL`
they're skipped; with `REPOMIND_INTEGRATION=1` a missing URL is an error instead. For a server that
can't create databases, set `TEST_DATABASE_SHARED=1` and run with `--no-file-parallelism`.

The schema snapshot (`test/__snapshots__/schema.int.test.ts.snap`) changes only with a new migration.

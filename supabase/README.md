# Supabase

The database schema is defined in [`packages/db`](../packages/db) and applied with Drizzle migrations:

```bash
DATABASE_DIRECT_URL=postgres://… pnpm --filter @repomind/db migrate
```

Use the **direct** connection string (port 5432), not the transaction pooler (6543). See
[packages/db/README.md](../packages/db/README.md).

[`legacy/`](./legacy) holds the pre-rebuild schema; the new code doesn't use it.

# @repomind/worker

Node service that claims jobs from the Postgres queue, downloads repository tarballs, runs `@repomind/core` in a child process, and uploads graph artifacts. Runs in Docker on a VPS (03 §6).

```sh
pnpm --filter @repomind/worker dev     # tsx watch
pnpm --filter @repomind/worker build   # dist/main.js
```

Configuration: see `.env.example`. Status: scaffold (S01); the job loop arrives in S05.

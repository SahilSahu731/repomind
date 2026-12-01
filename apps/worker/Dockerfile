# syntax=docker/dockerfile:1.7
# RepoMind worker (RM-0509). Build from the repository root:
#   docker build -f apps/worker/Dockerfile --build-arg REPOMIND_VERSION=$(git rev-parse --short HEAD) -t repomind-worker .

FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable

# --- Build: install, build the worker and its workspace dependencies, then a pruned production copy.
FROM base AS build
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@repomind/worker..."
RUN pnpm turbo run build --filter "@repomind/worker..."
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @repomind/worker deploy --prod --legacy /out

# --- Runtime: non-root, nothing but the bundle and its production dependencies.
FROM node:22-slim AS runtime
ARG REPOMIND_VERSION=dev
ENV NODE_ENV=production \
    REPOMIND_VERSION=${REPOMIND_VERSION} \
    WORK_DIR=/work \
    HEALTH_HOST=127.0.0.1 \
    HEALTH_PORT=8081
WORKDIR /app
COPY --from=build --chown=root:root /out /app
RUN mkdir -p /work && chown node:node /work && chmod 700 /work
USER node
# The worker writes only to WORK_DIR; run with a read-only root filesystem (see deploy/worker/docker-compose.yml).
VOLUME ["/work"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8081/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
STOPSIGNAL SIGTERM
CMD ["node", "--conditions=react-server", "--enable-source-maps", "dist/main.js"]

# syntax=docker/dockerfile:1

FROM oven/bun:1.3.6 AS bun

FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM base AS production-dependencies
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM dependencies AS builder
COPY . .
# The build needs no database, storage credentials or administrator password.
RUN bun run build

FROM base AS runner
ENV NODE_ENV=production \
    APP_HOST=0.0.0.0 \
    APP_PORT=3510
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=builder --chown=node:node /app/scripts ./scripts
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/drizzle ./drizzle
# This app currently keeps assets under src/app; preserve public assets if added.
COPY --from=builder --chown=node:node /app/public ./public
RUN mkdir -p .runtime && chown node:node .runtime
USER node
EXPOSE 3510
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.APP_PORT || '3510') + '/api/health', { signal: AbortSignal.timeout(8000) }).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["bun", "scripts/start.ts"]

# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
# Debian base (not Alpine) — the TypeScript 7 npm compiler ships glibc-linked binaries with no
# musl variant, so every stage that compiles TypeScript (and the runner, for native-module ABI
# compatibility) must be glibc.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/apps/claw-security-watchdog

# Every dependency comes from the committed lockfile (`npm ci`), for this service and the shared
# packages it builds. Only manifests are copied here, so a source change reinstalls nothing.
FROM base AS manifests
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-constants/package.json packages/shared-constants/
COPY packages/shared-settings/package.json packages/shared-settings/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-utilities/package.json packages/shared-utilities/
COPY apps/claw-security-watchdog/package.json apps/claw-security-watchdog/

FROM manifests AS deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-security-watchdog \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities

FROM manifests AS prod-deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-security-watchdog \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities
# Holds anything npm could not hoist to the root; usually empty.
RUN mkdir -p apps/claw-security-watchdog/node_modules

FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ /app/tools/typescript/
COPY packages/ /app/packages/
COPY apps/claw-security-watchdog/ .
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-settings && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build
# Test doubles only: they import the Prisma ORM, which a service without a database does not ship.
RUN rm -rf /app/packages/shared-utilities/dist/prisma-testing
RUN npm run build
# These hold build tools only. Anything the runtime needs comes from prod-deps.
RUN rm -rf /app/packages/*/node_modules

FROM node:${NODE_VERSION}-bookworm-slim AS runner
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
# The server runs `node` only. npm carries its own libraries, which fail the image scan (ADR-246).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup --system --gid 1001 watchdog
RUN adduser --system --uid 1001 watchdog
COPY --from=builder /app/apps/claw-security-watchdog/dist ./dist
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/claw-security-watchdog/node_modules ./dist/node_modules
COPY --from=builder /app/apps/claw-security-watchdog/package.json ./package.json
COPY --from=prod-deps /app/packages /app/packages
COPY --from=builder /app/packages /app/packages
# The exploit watch reads which package versions this build ships (the image has no npm). ADR-284.
COPY --from=manifests /app/package-lock.json ./inventory/package-lock.json
# The retention archive volume copies this owner while it is empty. Root-owned, no archive can be
# written and retention never deletes anything.
RUN mkdir -p /var/lib/watchdog/archive /block-outbox && chown 1001:1001 /var/lib/watchdog/archive /block-outbox
USER watchdog

# This container talks to its OWN MongoDB only — a dedicated `mongo-security-watchdog` service on
# the internal docker network, with its own password in WATCHDOG_MONGO_PASSWORD (baked into
# WATCHDOG_MONGO_URI; see README.md). Neither this container nor its Mongo is ever bound to a
# public port: no `EXPOSE` of a host-reachable port here, and the compose wiring a follow-up infra
# agent adds must bind both to 127.0.0.1 / the internal network only, never 0.0.0.0.
CMD ["node", "dist/main.js"]

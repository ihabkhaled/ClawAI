# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
# Debian base (not Alpine) — the TypeScript 7 npm compiler ships glibc-linked
# binaries with no musl variant. The builder runs the TypeScript 7 compiler, so every stage
# (and the runner, for native-module ABI compatibility) must be glibc.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/apps/claw-research-service

# Every dependency comes from the committed lockfile (`npm ci`), for this service and the shared
# packages it builds. Only manifests are copied here, so a source change reinstalls nothing.
# `prod-deps` is the tree the image ships; `deps` adds the build tools (ADR-246).
FROM base AS manifests
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-auth/package.json packages/shared-auth/
COPY packages/shared-constants/package.json packages/shared-constants/
COPY packages/shared-entitlements/package.json packages/shared-entitlements/
COPY packages/shared-rabbitmq/package.json packages/shared-rabbitmq/
COPY packages/shared-settings/package.json packages/shared-settings/
COPY packages/shared-settings-nest/package.json packages/shared-settings-nest/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-utilities/package.json packages/shared-utilities/
COPY apps/claw-research-service/package.json apps/claw-research-service/

FROM manifests AS deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-research-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-settings-nest \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities

FROM manifests AS prod-deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-research-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-settings-nest \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities
# --ignore-scripts skips Prisma's download, and the runtime user must never have to fetch an engine.
RUN node node_modules/@prisma/engines/scripts/postinstall.js \
  && ls node_modules/@prisma/engines/schema-engine-* >/dev/null
# Holds anything npm could not hoist to the root; usually empty.
RUN mkdir -p apps/claw-research-service/node_modules

FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ /app/tools/typescript/
COPY packages/ /app/packages/
COPY apps/claw-research-service/ .
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build \
 && cd /app/packages/shared-rabbitmq && npm run build \
 && cd /app/packages/shared-settings && npm run build \
 && cd /app/packages/shared-settings-nest && npm run build \
 && cd /app/packages/shared-auth && npm run build \
 && cd /app/packages/shared-entitlements && npm run build
RUN npx --no-install prisma7 generate
RUN npm run build
RUN mkdir -p dist/generated && cp -r src/generated/prisma dist/generated/prisma
RUN cp -r src/generated dist/generated 2>/dev/null || true
# These hold build tools only. Anything the runtime needs comes from prod-deps.
RUN rm -rf /app/packages/*/node_modules

FROM node:${NODE_VERSION}-bookworm-slim AS runner
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
# The server runs `node` only. npm carries its own libraries, which fail the image scan (ADR-246).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends openssl ca-certificates wget \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production
# The deep research price rules this image can run. scripts/deploy-prod.sh never deploys or rolls back to an
# image without it; tools/__tests__/deploy-prod-price-floor.test.mjs pins the value to the code.
LABEL claw.deep-research.price-rules="1"
WORKDIR /app
RUN addgroup --system --gid 1001 nestjs
RUN adduser --system --uid 1001 nestjs
COPY --from=builder /app/apps/claw-research-service/dist ./dist
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/claw-research-service/node_modules ./dist/node_modules
COPY --from=builder /app/apps/claw-research-service/package.json ./package.json
COPY --from=builder /app/apps/claw-research-service/prisma ./prisma
COPY --from=builder /app/apps/claw-research-service/prisma7.config.ts ./prisma7.config.ts
COPY --from=prod-deps /app/packages /app/packages
COPY --from=builder /app/packages /app/packages
# Fails the build if any shipped import (lazy ones too) has no package in this production-only tree.
RUN --mount=type=bind,source=tools/docker/verify-runtime-imports.mjs,target=/tmp/verify-runtime-imports.mjs \
  node /tmp/verify-runtime-imports.mjs /app/dist /app/packages /app/prisma
COPY scripts/docker-entrypoint.prod.sh /app/docker-entrypoint.prod.sh
COPY apps/claw-research-service/docker-entrypoint.prod.sh /app/docker-entrypoint.research.sh
RUN chmod +x /app/docker-entrypoint.prod.sh /app/docker-entrypoint.research.sh
# HeadlessFetchAdapter's Chromium, driven by Patchright (ADR-094, ADR-121).
# A world-readable, non-/root path because the browser is downloaded here as
# root but launched later as `nestjs` — the default (`~/.cache/ms-playwright`)
# resolves to `/root/...`, unreadable by any other user. Patchright reads the
# same PLAYWRIGHT_BROWSERS_PATH variable. `--with-deps` pulls the Debian
# system libraries Chromium needs to actually run (libnss3, libatk, fonts, …).
# impit (TLS impersonation) ships a prebuilt glibc binary
# (impit-linux-x64-gnu) as an optional dependency — no system package needed.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN node node_modules/patchright/cli.js install --with-deps chromium \
  && rm -rf /var/lib/apt/lists/* \
  && chmod -R o+rX /ms-playwright
USER nestjs
EXPOSE 4016
CMD ["sh", "/app/docker-entrypoint.research.sh"]

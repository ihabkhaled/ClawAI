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
WORKDIR /app/apps/claw-file-service

# Every dependency comes from the committed lockfile (`npm ci`), for this service and the shared
# packages it builds. Only manifests are copied here, so a source change reinstalls nothing.
# `prod-deps` is the tree the image ships; `deps` adds the build tools (ADR-246).
FROM base AS manifests
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-auth/package.json packages/shared-auth/
COPY packages/shared-constants/package.json packages/shared-constants/
COPY packages/shared-convert/package.json packages/shared-convert/
COPY packages/shared-entitlements/package.json packages/shared-entitlements/
COPY packages/shared-output-verify/package.json packages/shared-output-verify/
COPY packages/shared-rabbitmq/package.json packages/shared-rabbitmq/
COPY packages/shared-settings/package.json packages/shared-settings/
COPY packages/shared-settings-nest/package.json packages/shared-settings-nest/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-utilities/package.json packages/shared-utilities/
COPY apps/claw-file-service/package.json apps/claw-file-service/

FROM manifests AS deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-file-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-convert \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-output-verify \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-settings-nest \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities

FROM manifests AS prod-deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-file-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-convert \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-output-verify \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-settings-nest \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities
# --ignore-scripts skips Prisma's download, and the runtime user must never have to fetch an engine.
RUN node node_modules/@prisma/engines/scripts/postinstall.js \
  && ls node_modules/@prisma/engines/schema-engine-* >/dev/null
# Holds anything npm could not hoist to the root; usually empty.
RUN mkdir -p apps/claw-file-service/node_modules

FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ /app/tools/typescript/
COPY packages/ /app/packages/
COPY apps/claw-file-service/ .
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build \
 && cd /app/packages/shared-rabbitmq && npm run build \
 && cd /app/packages/shared-settings && npm run build \
 && cd /app/packages/shared-settings-nest && npm run build \
 && cd /app/packages/shared-convert && npm run build \
 && cd /app/packages/shared-output-verify && npm run build \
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
# util-linux gives us `runuser`, which the wrapper entrypoint uses to drop
# from root to nestjs after chowning the upload volume (Debian has no
# su-exec; runuser is the bookworm-native equivalent, matching llamacpp).
#
# ffmpeg (provides ffprobe) — multimodal batch 7 video processing. Only the
# runner needs it: the build stages never spawn it. Debian's package, run only
# through the bounded spawn wrapper (media-process.utility.ts).
# The server runs `node` only. npm carries its own libraries, which fail the image scan (ADR-246).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends openssl ca-certificates wget util-linux ffmpeg \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
# Fail the build, not the first video upload, if the binaries are missing.
RUN ffmpeg -hide_banner -version >/dev/null && ffprobe -hide_banner -version >/dev/null
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup --system --gid 1001 nestjs
RUN adduser --system --uid 1001 nestjs
# Pre-create the upload tree with nestjs ownership so brand-new
# named volumes inherit it on first mount (docker copies image-side
# directory contents + ownership into an empty volume). Existing
# volumes that already have root ownership are fixed by the entrypoint.
RUN mkdir -p /data/files && chown -R nestjs:nestjs /data
COPY --from=builder /app/apps/claw-file-service/dist ./dist
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/claw-file-service/node_modules ./dist/node_modules
# 7z-wasm loads 7zz.wasm from its own package directory at runtime (ADR-114).
# Fail the build, not the first .7z upload, if the asset did not make it.
RUN test -f /app/node_modules/7z-wasm/7zz.wasm
COPY --from=builder /app/apps/claw-file-service/package.json ./package.json
COPY --from=builder /app/apps/claw-file-service/prisma ./prisma
COPY --from=builder /app/apps/claw-file-service/prisma7.config.ts ./prisma7.config.ts
COPY --from=prod-deps /app/packages /app/packages
COPY --from=builder /app/packages /app/packages
# Fails the build if any shipped import (lazy ones too) has no package in this production-only tree.
RUN --mount=type=bind,source=tools/docker/verify-runtime-imports.mjs,target=/tmp/verify-runtime-imports.mjs \
  node /tmp/verify-runtime-imports.mjs /app/dist /app/packages /app/prisma
COPY scripts/docker-entrypoint.prod.sh /app/docker-entrypoint.prod.sh
COPY apps/claw-file-service/docker-entrypoint.prod.sh /app/docker-entrypoint.file.sh
RUN chmod +x /app/docker-entrypoint.prod.sh /app/docker-entrypoint.file.sh
# The image never runs the server as root. An upload volume left root-owned needs one repair:
# production compose starts this service as `user: '0:0'`, and the entrypoint fixes the ownership, then
# drops to nestjs with runuser before NestJS boots. Started any other way it is nestjs from the first line.
USER nestjs
EXPOSE 4006
CMD ["sh", "/app/docker-entrypoint.file.sh"]

# Production multi-stage build for claw-llamacpp-service.
#
# IMPORTANT: must use a glibc-based image (Debian) NOT Alpine.
# llama-server (downloaded at runtime from ggml-org/llama.cpp GitHub releases)
# is glibc-linked and references symbols (__res_init, pthread_cond_clockwait,
# __wmemcpy_chk) that musl + gcompat cannot satisfy. See
# .claude/Integrations/llamacpp__QA_output.md for the diagnosis.
# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/apps/claw-llamacpp-service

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
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-utilities/package.json packages/shared-utilities/
COPY apps/claw-llamacpp-service/package.json apps/claw-llamacpp-service/

FROM manifests AS deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-llamacpp-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities

FROM manifests AS prod-deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-llamacpp-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities
# --ignore-scripts skips Prisma's download, and the runtime user must never have to fetch an engine.
RUN node node_modules/@prisma/engines/scripts/postinstall.js \
  && ls node_modules/@prisma/engines/schema-engine-* >/dev/null
# Holds anything npm could not hoist to the root; usually empty.
RUN mkdir -p apps/claw-llamacpp-service/node_modules

FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ /app/tools/typescript/
COPY packages/ /app/packages/
COPY apps/claw-llamacpp-service/ .
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build \
 && cd /app/packages/shared-rabbitmq && npm run build \
 && cd /app/packages/shared-auth && npm run build \
 && cd /app/packages/shared-entitlements && npm run build
RUN npx --no-install prisma7 generate
RUN npm run build
RUN mkdir -p dist/generated && cp -r src/generated/prisma dist/generated/prisma
RUN cp -r src/generated dist/generated 2>/dev/null || true

# Final stage MUST also be Debian-glibc so the downloaded llama-server can run.
# Runtime apt deps are the same set the dev image needs to extract release
# archives + dlopen the OpenMP runtime.
# These hold build tools only. Anything the runtime needs comes from prod-deps.
RUN rm -rf /app/packages/*/node_modules

FROM node:${NODE_VERSION}-bookworm-slim AS runner
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
# util-linux gives us `runuser` which the entrypoint uses to drop privileges
# from root to nestjs after fixing volume ownership. Pre-installed on
# bookworm-slim base; explicit `apt-get install util-linux` is belt-and-
# suspenders so future base-image slimming doesn't break the entrypoint.
# The server runs `node` only. npm carries its own libraries, which fail the image scan (ADR-246).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends \
       openssl \
       curl \
       ca-certificates \
       tar \
       xz-utils \
       unzip \
       libgomp1 \
       util-linux \
       libvulkan1 \
       mesa-vulkan-drivers \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
# libvulkan1 + mesa-vulkan-drivers let the Linux Vulkan llama-server build
# load NVIDIA / AMD Vulkan ICDs at runtime. On NVIDIA hosts the ICD is
# mounted by nvidia-container-toolkit when NVIDIA_DRIVER_CAPABILITIES
# includes `graphics`. mesa-vulkan-drivers covers AMD/Intel iGPU paths.
ENV NODE_ENV=production
WORKDIR /app
RUN groupadd --system --gid 1001 nestjs && useradd --system --uid 1001 --gid 1001 nestjs
# Pre-create the llamacpp data tree with nestjs ownership so brand-new
# named volumes inherit it on first mount (docker copies image-side
# directory contents + ownership into an empty volume). Existing
# volumes that already have root ownership are fixed by the entrypoint.
RUN mkdir -p /var/lib/claw/llamacpp/bin /var/lib/claw/llamacpp/models \
             /var/lib/claw/llamacpp/tmp /var/lib/claw/llamacpp/cache \
  && chown -R nestjs:nestjs /var/lib/claw
COPY --from=builder /app/apps/claw-llamacpp-service/dist ./dist
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/claw-llamacpp-service/node_modules ./dist/node_modules
COPY --from=builder /app/apps/claw-llamacpp-service/package.json ./package.json
COPY --from=builder /app/apps/claw-llamacpp-service/prisma ./prisma
COPY --from=builder /app/apps/claw-llamacpp-service/prisma7.config.ts ./prisma7.config.ts
COPY --from=prod-deps /app/packages /app/packages
COPY --from=builder /app/packages /app/packages
# Fails the build if any shipped import (lazy ones too) has no package in this production-only tree.
RUN --mount=type=bind,source=tools/docker/verify-runtime-imports.mjs,target=/tmp/verify-runtime-imports.mjs \
  node /tmp/verify-runtime-imports.mjs /app/dist /app/packages /app/prisma
COPY scripts/docker-entrypoint.prod.sh /app/docker-entrypoint.prod.sh
COPY apps/claw-llamacpp-service/docker-entrypoint.prod.sh /app/docker-entrypoint.llamacpp.sh
RUN chmod +x /app/docker-entrypoint.prod.sh /app/docker-entrypoint.llamacpp.sh
# The image never runs the server as root. A data volume left root-owned needs one repair: production
# compose starts this service as `user: '0:0'`, and the entrypoint fixes the ownership, then drops to
# nestjs with runuser before NestJS boots. Started any other way it is nestjs from the first line.
USER nestjs
EXPOSE 4017
CMD ["sh", "/app/docker-entrypoint.llamacpp.sh"]

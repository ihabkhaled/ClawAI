# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
WORKDIR /app/apps/claw-convert-worker

# Every dependency comes from the committed lockfile (`npm ci`, ADR-246).
FROM base AS manifests
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-constants/package.json packages/shared-constants/
COPY packages/shared-convert/package.json packages/shared-convert/
COPY packages/shared-settings/package.json packages/shared-settings/
COPY packages/shared-types/package.json packages/shared-types/
COPY apps/claw-convert-worker/package.json apps/claw-convert-worker/

FROM manifests AS deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-convert-worker \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-convert \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-types

FROM manifests AS prod-deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-convert-worker \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-convert \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-types
# Holds anything npm could not hoist to the root.
RUN mkdir -p apps/claw-convert-worker/node_modules

FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ /app/tools/typescript/
COPY packages/ /app/packages/
COPY apps/claw-convert-worker/ .
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-settings && npm run build \
 && cd /app/packages/shared-convert && npm run build
RUN npm run build
# These hold build tools only. Anything the runtime needs comes from prod-deps.
RUN rm -rf /app/packages/*/node_modules

# The programs the engines run, and their fonts and language data. Engine owners check against real
# binaries with `docker build --target system` (see CLAUDE.md).
FROM node:${NODE_VERSION}-bookworm-slim AS system
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends ca-certificates \
    ffmpeg qpdf poppler-utils 7zip libarchive-tools libheif-examples util-linux \
    fontconfig fonts-noto-core fonts-noto-cjk fonts-noto-mono fonts-noto-color-emoji \
    tesseract-ocr tesseract-ocr-eng tesseract-ocr-ara tesseract-ocr-deu tesseract-ocr-spa \
    tesseract-ocr-fra tesseract-ocr-ita tesseract-ocr-por tesseract-ocr-rus tesseract-ocr-jpn \
    tesseract-ocr-chi-sim tesseract-ocr-chi-tra tesseract-ocr-hin tesseract-ocr-fas tesseract-ocr-tha \
    tesseract-ocr-urd tesseract-ocr-heb tesseract-ocr-ben tesseract-ocr-kor tesseract-ocr-vie \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

FROM system AS runner
ENV NODE_ENV=production
# The root filesystem is read-only in compose; /tmp is the only writable place.
ENV HOME=/tmp
WORKDIR /app
RUN addgroup --system --gid 1001 convert
RUN adduser --system --uid 1001 --ingroup convert convert
COPY --from=builder /app/apps/claw-convert-worker/dist ./dist
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/claw-convert-worker/node_modules ./dist/node_modules
COPY --from=builder /app/apps/claw-convert-worker/package.json ./package.json
COPY apps/claw-convert-worker/THIRD_PARTY_NOTICES.md ./THIRD_PARTY_NOTICES.md
COPY --from=prod-deps /app/packages /app/packages
COPY --from=builder /app/packages /app/packages
# Fails the build if any shipped import (lazy ones too) has no package in this production-only tree.
RUN --mount=type=bind,source=tools/docker/verify-runtime-imports.mjs,target=/tmp/verify-runtime-imports.mjs \
  node /tmp/verify-runtime-imports.mjs /app/dist /app/packages
USER convert
EXPOSE 4023
CMD ["node", "dist/main.js"]

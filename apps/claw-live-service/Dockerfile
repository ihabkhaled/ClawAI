# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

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
COPY apps/claw-live-service/package.json apps/claw-live-service/

FROM manifests AS deps
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-live-service \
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
    --workspace=claw-live-service \
    --workspace=packages/shared-auth \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-rabbitmq \
    --workspace=packages/shared-settings \
    --workspace=packages/shared-settings-nest \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities
# onnxruntime-node (Highlight word timing, ADR-247) ships every platform's library and the image runs
# Linux only. Its install script stays skipped: the Linux CPU library is in the package, and the script
# only downloads GPU ones. The `ls` fails the build if the Linux library ever leaves the package.
RUN ls node_modules/onnxruntime-node/bin/napi-v6/linux/*/onnxruntime_binding.node >/dev/null \
  && rm -rf node_modules/onnxruntime-node/bin/napi-v6/darwin node_modules/onnxruntime-node/bin/napi-v6/win32
# Holds anything npm could not hoist to the root; usually empty.
RUN mkdir -p apps/claw-live-service/node_modules

FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ /app/tools/typescript/
COPY tools/prisma/ /app/tools/prisma/
COPY packages/ /app/packages/
COPY apps/claw-live-service/ ./apps/claw-live-service/
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build \
 && cd /app/packages/shared-entitlements && npm run build \
 && cd /app/packages/shared-rabbitmq && npm run build \
 && cd /app/packages/shared-settings && npm run build \
 && cd /app/packages/shared-settings-nest && npm run build \
 && cd /app/packages/shared-auth && npm run build
WORKDIR /app/apps/claw-live-service
RUN npm run build
# These hold build tools only. Anything the runtime needs comes from prod-deps.
RUN rm -rf /app/packages/*/node_modules

FROM node:${NODE_VERSION}-bookworm-slim AS runner
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
ENV NODE_ENV=production
WORKDIR /app
# Debian security updates the base image does not have yet.
# ffmpeg: the chunker, frame sampler and fixture broadcaster spawn it (bounded). Only the runner needs it.
# fontconfig + Noto: Highlight Studio burns captions with libass in all 13 UI languages (CJK, Arabic,
# Persian, Devanagari, Thai, Cyrillic, Latin); fc-cache runs as root so the non-root user reads a warm cache.
# The font directories get a whole-second mtime first: the image layer keeps only whole seconds, fontconfig
# compares nanoseconds, and a mismatch made every cache look stale, so each ffmpeg run rescanned every font
# and printed "No writable cache directories" (measured 2026-11-29).
# The server runs `node` only. npm carries its own libraries, which fail the image scan (ADR-246).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends ffmpeg fontconfig fonts-noto-core fonts-noto-cjk \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /usr/local/share/fonts \
  && find /usr/share/fonts /usr/local/share/fonts -type d -exec touch -c -d "@$(date +%s)" {} + \
  && fc-cache -f \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
# Fail the build, not the first live run, if the binaries are missing.
RUN ffmpeg -hide_banner -version >/dev/null && ffprobe -hide_banner -version >/dev/null
# Fail the build, not the first render, if Debian's ffmpeg lacks what Highlight Studio uses: libx264 + AAC
# to encode, libass (`ass`) for captions, scdet, ebur128 and silencedetect to find cuts, loudness and gaps,
# loudnorm, boxblur, overlay and thumbnail to render a clip and pick its thumbnail.
# A font must cover every caption language (fontconfig tags), or libass draws empty boxes.
RUN ffmpeg -hide_banner -encoders 2>/dev/null | awk '{ print $2 }' >/tmp/ffmpeg-encoders \
  && ffmpeg -hide_banner -filters 2>/dev/null | awk '{ print $2 }' >/tmp/ffmpeg-filters \
  && for encoder in libx264 aac; do \
       grep -qx "$encoder" /tmp/ffmpeg-encoders || { echo "ffmpeg lacks the $encoder encoder" >&2; exit 1; }; \
     done \
  && for filter in ass scdet ebur128 silencedetect loudnorm boxblur overlay thumbnail; do \
       grep -qx "$filter" /tmp/ffmpeg-filters || { echo "ffmpeg lacks the $filter filter" >&2; exit 1; }; \
     done \
  && for lang in en ar de es fa fr hi it ja pt ru th zh-cn; do \
       fc-list ":lang=$lang" family | grep -q . || { echo "no installed font covers $lang" >&2; exit 1; }; \
     done \
  && rm -f /tmp/ffmpeg-encoders /tmp/ffmpeg-filters
# yt-dlp: server pull for every platform except Twitch's native path (ADR-221, 2026-11-23). A pinned
# standalone build, checksum-verified; Node (already here) is its JavaScript runtime. Bump both ARGs together.
ARG YTDLP_VERSION=2026.12.06
ARG YTDLP_SHA256=babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046
ADD https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_linux /usr/local/bin/yt-dlp
RUN echo "${YTDLP_SHA256}  /usr/local/bin/yt-dlp" | sha256sum -c -   && chmod 0755 /usr/local/bin/yt-dlp && yt-dlp --version >/dev/null
# The word-timing model (ADR-247): wav2vec2-base-960h, int8 ONNX, Apache-2.0 (Meta AI; ONNX export by
# Xenova). It places a transcript's own words on its audio. The highlight worker has no route out, so
# the file is baked in, pinned to one revision and checksum-verified. Bump both ARGs together.
ARG WORD_TIMING_MODEL_REVISION=a19f851b3d42865797e410752b4c570c871e4825
ARG WORD_TIMING_MODEL_SHA256=cd5040c147381580ed73258143dd8e0c28e800a09e74ee42ee2b3e8cb4d760a3
ADD https://huggingface.co/Xenova/wav2vec2-base-960h/resolve/${WORD_TIMING_MODEL_REVISION}/onnx/model_quantized.onnx /opt/claw-models/highlight-word-timing/model.onnx
RUN echo "${WORD_TIMING_MODEL_SHA256}  /opt/claw-models/highlight-word-timing/model.onnx" | sha256sum -c - \
  && chmod 0755 /opt/claw-models /opt/claw-models/highlight-word-timing \
  && chmod 0644 /opt/claw-models/highlight-word-timing/model.onnx
RUN addgroup --system --gid 1001 nestjs && adduser --system --uid 1001 nestjs
# Highlight Studio volumes mount here (highlight-work-data, highlight-clips-data, highlight-upload-data). Created nestjs-owned
# BEFORE `USER`: a new named volume copies this ownership on first mount, so the non-root user can write.
RUN mkdir -p /var/lib/claw-highlights/work /var/lib/claw-highlights/clips /var/lib/claw-highlights/uploads \
  && chown -R nestjs:nestjs /var/lib/claw-highlights
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/dist ./dist
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/package.json ./package.json
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/prisma ./prisma
# The QA fixture stream (real speech, ADR-221); read relative to WORKDIR /app.
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/fixtures ./fixtures
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/prisma.config.ts ./prisma.config.ts
# The migration step reads the emitted contract where prisma.config.ts says it is.
COPY --from=builder /app/apps/claw-live-service/src/generated/prisma/contract.json ./src/generated/prisma/
COPY tools/prisma/migrate-service.mjs tools/prisma/orm-cli.mjs ./tools/prisma/
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/claw-live-service/node_modules ./dist/node_modules
COPY --from=prod-deps /app/packages /app/packages
COPY --from=builder /app/packages /app/packages
# Fails the build if any shipped import (lazy ones too) has no package in this production-only tree.
RUN --mount=type=bind,source=tools/docker/verify-runtime-imports.mjs,target=/tmp/verify-runtime-imports.mjs \
  node /tmp/verify-runtime-imports.mjs /app/dist /app/packages /app/prisma
COPY scripts/docker-entrypoint.prod.sh /app/docker-entrypoint.prod.sh
# LIVE_ROLE decides whether this container migrates and seeds (api, all, unset) or not (highlight-worker).
COPY apps/claw-live-service/docker-entrypoint.prod.sh /app/docker-entrypoint.live.sh
RUN chmod +x /app/docker-entrypoint.prod.sh /app/docker-entrypoint.live.sh
USER nestjs
EXPOSE 4022
CMD ["sh", "/app/docker-entrypoint.live.sh"]

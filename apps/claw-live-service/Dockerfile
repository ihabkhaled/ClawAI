FROM node:26-bookworm-slim AS base
RUN node -e "const[a,b,c]=process.versions.node.split('.').map(Number),f={22:[23,4],24:[22,1],26:[12,1]}[a];if(!(a>26||f&&(b>f[0]||b===f[0]&&c>=f[1]))){console.error('Node '+process.version+' is below the CVE-2026-111497 floor');process.exit(1)}"
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json ./package.json
COPY tools/typescript/ ./tools/typescript/
COPY .npmrc ./.npmrc
COPY packages/ ./packages/
COPY apps/claw-live-service/package.json ./apps/claw-live-service/package.json
RUN npm install --ignore-scripts --legacy-peer-deps
RUN npm install --ignore-scripts --legacy-peer-deps --no-save \
  "@typescript/typescript-linux-x64@$(node -p "require('/app/node_modules/typescript7/package.json').version")"

FROM base AS builder
COPY --from=deps /app /app
COPY apps/claw-live-service/ ./apps/claw-live-service/
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build \
 && cd /app/packages/shared-entitlements && npm run build \
 && cd /app/packages/shared-rabbitmq && npm run build \
 && cd /app/packages/shared-auth && npm run build
WORKDIR /app/apps/claw-live-service
RUN npm run build

FROM node:26-bookworm-slim AS runner
RUN node -e "const[a,b,c]=process.versions.node.split('.').map(Number),f={22:[23,4],24:[22,1],26:[12,1]}[a];if(!(a>26||f&&(b>f[0]||b===f[0]&&c>=f[1]))){console.error('Node '+process.version+' is below the CVE-2026-111497 floor');process.exit(1)}"
ENV NODE_ENV=production
WORKDIR /app
# Patch what the base image ships: Debian packages and the bundled npm carry fixed HIGH/CRITICAL CVEs
# (perl-base, brace-expansion) that the Trivy image scan in CI fails on.
# ffmpeg: the chunker, frame sampler and fixture broadcaster spawn it (bounded). Only the runner needs it.
# fontconfig + Noto: Highlight Studio burns captions with libass in all 13 UI languages (CJK, Arabic,
# Persian, Devanagari, Thai, Cyrillic, Latin); fc-cache runs as root so the non-root user reads a warm cache.
# The font directories get a whole-second mtime first: the image layer keeps only whole seconds, fontconfig
# compares nanoseconds, and a mismatch made every cache look stale, so each ffmpeg run rescanned every font
# and printed "No writable cache directories" (measured 2026-11-29).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends ffmpeg fontconfig fonts-noto-core fonts-noto-cjk \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /usr/local/share/fonts \
  && find /usr/share/fonts /usr/local/share/fonts -type d -exec touch -c -d "@$(date +%s)" {} + \
  && fc-cache -f \
  && npm install -g npm@latest --no-audit --no-fund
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
ARG YTDLP_VERSION=2026.10.26
ARG YTDLP_SHA256=767ba9dce7052aa196f8b12652f433d76de128ba168966fa84b6394d5e6c6795
ADD https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_linux /usr/local/bin/yt-dlp
RUN echo "${YTDLP_SHA256}  /usr/local/bin/yt-dlp" | sha256sum -c -   && chmod 0755 /usr/local/bin/yt-dlp && yt-dlp --version >/dev/null
RUN addgroup --system --gid 1001 nestjs && adduser --system --uid 1001 nestjs
# Highlight Studio volumes mount here (highlight-work-data, highlight-clips-data). Created nestjs-owned
# BEFORE `USER`: a new named volume copies this ownership on first mount, so the non-root user can write.
RUN mkdir -p /var/lib/claw-highlights/work /var/lib/claw-highlights/clips \
  && chown -R nestjs:nestjs /var/lib/claw-highlights
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/dist ./dist
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/package.json ./package.json
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/prisma ./prisma
# The QA fixture stream (real speech, ADR-221); read relative to WORKDIR /app.
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/fixtures ./fixtures
COPY --from=builder --chown=nestjs:nestjs /app/apps/claw-live-service/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/node_modules ./node_modules
# The bundled npm ships brace-expansion 5.0.9 (HIGH CVE, fixed in 5.0.10): swap in the patched copy the
# install resolved (same major, same balanced-match). The native TypeScript compiler is a build tool built
# with a Go runtime that carries stdlib CVEs; the service never runs it, so it does not ship.
COPY --from=builder /app/node_modules/brace-expansion /usr/local/lib/node_modules/npm/node_modules/brace-expansion
RUN rm -f /app/node_modules/@typescript/typescript-linux-x64/lib/tsc
# Two more HIGH CVEs with fixed releases: undici inside the bundled npm, and deepmerge-ts that Prisma's config
# loader pins exactly. Same-major patch for undici; deepmerge-ts 8 keeps the mergeDeep API Prisma uses.
RUN mkdir /tmp/patch && cd /tmp/patch   && npm pack undici@6.29.1 deepmerge-ts@8.0.0 --silent   && mkdir u d && tar -xzf undici-6.29.1.tgz -C u && tar -xzf deepmerge-ts-8.0.0.tgz -C d   && rm -rf /usr/local/lib/node_modules/npm/node_modules/undici /app/node_modules/deepmerge-ts   && cp -r u/package /usr/local/lib/node_modules/npm/node_modules/undici   && cp -r d/package /app/node_modules/deepmerge-ts   && rm -rf /tmp/patch /root/.npm
RUN chown -R nestjs:nestjs /app/node_modules/@prisma/engines
COPY --from=builder /app/packages /app/packages
COPY scripts/docker-entrypoint.prod.sh /app/docker-entrypoint.prod.sh
# LIVE_ROLE decides whether this container migrates and seeds (api, all, unset) or not (highlight-worker).
COPY apps/claw-live-service/docker-entrypoint.prod.sh /app/docker-entrypoint.live.sh
RUN chmod +x /app/docker-entrypoint.prod.sh /app/docker-entrypoint.live.sh
USER nestjs
EXPOSE 4022
CMD ["sh", "/app/docker-entrypoint.live.sh"]

# The frontend is an npm workspace of the monorepo, and its package.json
# depends on @claw/shared-types. Installing from an app-only build context makes
# npm treat that as a public registry package and the install dies on a 404, so
# every stage below works from the repo root — the same reason Dockerfile.dev
# and every service Dockerfile do. Build context is `..` (see
# docker/docker-compose.prod.services.yml).
# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
WORKDIR /app

# Install dependencies from the monorepo root so npm resolves @claw/* to the
# local workspaces instead of the public registry.
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-constants/package.json packages/shared-constants/
COPY packages/shared-entitlements/package.json packages/shared-entitlements/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-utilities/package.json packages/shared-utilities/
COPY apps/claw-frontend/package.json apps/claw-frontend/
# `npm ci` installs exactly what the lockfile pins, for this app and the shared
# packages it builds (ADR-246).
#
# No --legacy-peer-deps. The repository's own .npmrc spells out why: peer
# conflicts here are resolved with npm `overrides` in package.json, because
# legacy-peer-deps silently strips transitive deps from the install tree. It did
# exactly that to this image — `next` never landed in node_modules and the
# production build died with `sh: next: not found` (exit 127).
RUN --mount=type=cache,id=claw-npm,target=/root/.npm \
  npm ci --ignore-scripts --no-audit --no-fund --include-workspace-root \
    --workspace=claw-frontend \
    --workspace=packages/shared-constants \
    --workspace=packages/shared-entitlements \
    --workspace=packages/shared-types \
    --workspace=packages/shared-utilities

# Build
FROM base AS builder
COPY --from=deps /app /app
COPY tools/typescript/ ./tools/typescript/
COPY packages/ ./packages/
COPY apps/claw-frontend/ ./apps/claw-frontend/
# A dist/ from the build host must never reach the image: every package is compiled here.
RUN rm -rf /app/packages/*/dist /app/packages/*/*.tsbuildinfo

# Every @claw/* package resolves through its `main`/`types` fields to dist/,
# which is gitignored, so each has to be compiled before Next traces the
# imports. Order matters: shared-types imports from shared-constants, and
# shared-utilities imports from both.
#
# shared-utilities is here for its `./money` subpath only - the one
# toLocalizedMoneyView both the frontend and payment-service convert through.
# Importing the package root would pull NestJS into the client bundle.
RUN cd /app/packages/shared-constants && npm run build \
 && cd /app/packages/shared-types && npm run build \
 && cd /app/packages/shared-utilities && npm run build \
 && cd /app/packages/shared-entitlements && npm run build

WORKDIR /app/apps/claw-frontend

# NEXT_PUBLIC_* values are INLINED INTO THE CLIENT BUNDLE AT BUILD TIME.
#
# This is the part that catches people: putting one in .env or compose `env_file`
# makes it visible to the Node process at runtime, but the browser never reads
# that — Next replaced `process.env.NEXT_PUBLIC_X` with a literal during
# `npm run build`. If the value was absent then, the literal is `undefined`
# forever, and no amount of restarting the container changes it.
#
# That is exactly how PayPal checkout broke: NEXT_PUBLIC_PAYPAL_CLIENT_ID was
# set in .env and present in `docker exec claw-frontend printenv`, yet the
# client bundle carried `undefined`, so the SDK loader rejected with "PayPal
# client ID is not configured" and the dialog showed "We could not load the
# secure payment form".
#
# So EVERY NEXT_PUBLIC_* the client references must be declared here AND passed
# as a build arg in docker/docker-compose.prod.services.yml. Adding a new one to
# .env alone is not enough — it must be added in both places, and the image
# rebuilt (not restarted) for the change to reach a browser.
#
# These are public by definition: they ship to every visitor in the JS bundle.
# Never pass a secret through this path — PAYPAL_CLIENT_SECRET and friends stay
# server-side, read at runtime by the payment service.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}

ARG NEXT_PUBLIC_PAYPAL_CLIENT_ID=
ENV NEXT_PUBLIC_PAYPAL_CLIENT_ID=${NEXT_PUBLIC_PAYPAL_CLIENT_ID}

# Analytics container ids. Baked at build time like every other
# NEXT_PUBLIC_ value: without the ARG/ENV pair the variable is undefined in
# the browser no matter what .env says, and the tag silently never loads.
ARG NEXT_PUBLIC_GTM_ID=
ENV NEXT_PUBLIC_GTM_ID=${NEXT_PUBLIC_GTM_ID}
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID=
ENV NEXT_PUBLIC_GA_MEASUREMENT_ID=${NEXT_PUBLIC_GA_MEASUREMENT_ID}

ARG NEXT_PUBLIC_ADSENSE_CLIENT_ID=
ENV NEXT_PUBLIC_ADSENSE_CLIENT_ID=${NEXT_PUBLIC_ADSENSE_CLIENT_ID}
ARG NEXT_PUBLIC_ADSENSE_SERVING_ENABLED=
ENV NEXT_PUBLIC_ADSENSE_SERVING_ENABLED=${NEXT_PUBLIC_ADSENSE_SERVING_ENABLED}
ARG NEXT_PUBLIC_ADSENSE_REVIEW_MODE=
ENV NEXT_PUBLIC_ADSENSE_REVIEW_MODE=${NEXT_PUBLIC_ADSENSE_REVIEW_MODE}
ARG NEXT_PUBLIC_ADSENSE_HOME_SLOT=
ENV NEXT_PUBLIC_ADSENSE_HOME_SLOT=${NEXT_PUBLIC_ADSENSE_HOME_SLOT}
ARG NEXT_PUBLIC_ADSENSE_CONTENT_SLOT=
ENV NEXT_PUBLIC_ADSENSE_CONTENT_SLOT=${NEXT_PUBLIC_ADSENSE_CONTENT_SLOT}
ARG NEXT_PUBLIC_ADSENSE_SHARED_CHAT_TOP_SLOT=
ENV NEXT_PUBLIC_ADSENSE_SHARED_CHAT_TOP_SLOT=${NEXT_PUBLIC_ADSENSE_SHARED_CHAT_TOP_SLOT}
ARG NEXT_PUBLIC_ADSENSE_SHARED_CHAT_INLINE_SLOT=
ENV NEXT_PUBLIC_ADSENSE_SHARED_CHAT_INLINE_SLOT=${NEXT_PUBLIC_ADSENSE_SHARED_CHAT_INLINE_SLOT}
ARG NEXT_PUBLIC_ADSENSE_SHARED_CHAT_BOTTOM_SLOT=
ENV NEXT_PUBLIC_ADSENSE_SHARED_CHAT_BOTTOM_SLOT=${NEXT_PUBLIC_ADSENSE_SHARED_CHAT_BOTTOM_SLOT}

ARG NEXT_PUBLIC_SOCIAL_X_URL=
ENV NEXT_PUBLIC_SOCIAL_X_URL=${NEXT_PUBLIC_SOCIAL_X_URL}
ARG NEXT_PUBLIC_SOCIAL_LINKEDIN_URL=
ENV NEXT_PUBLIC_SOCIAL_LINKEDIN_URL=${NEXT_PUBLIC_SOCIAL_LINKEDIN_URL}
ARG NEXT_PUBLIC_SOCIAL_DISCORD_URL=
ENV NEXT_PUBLIC_SOCIAL_DISCORD_URL=${NEXT_PUBLIC_SOCIAL_DISCORD_URL}

ARG NEXT_PUBLIC_ROUTING_DEBUG_CONTEXT_INSPECTOR_ENABLED=
ENV NEXT_PUBLIC_ROUTING_DEBUG_CONTEXT_INSPECTOR_ENABLED=${NEXT_PUBLIC_ROUTING_DEBUG_CONTEXT_INSPECTOR_ENABLED}

RUN npm run build

# Production
FROM base AS runner
# The compose healthcheck is `wget`, which bookworm-slim does not ship (Alpine's busybox did).
# Without it the container serves traffic but is marked unhealthy and every deploy rolls back.
# `upgrade` takes the Debian security updates the base image does not have yet. The server runs `node` only, so
# the bundled npm goes: it carries its own libraries, which failed CI's image scan on 2026-11-30.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends wget \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nextjs
RUN adduser --system --uid 1001 nextjs

# `outputFileTracingRoot` in next.config.mjs is the monorepo root, so the
# standalone bundle keeps the workspace layout: node_modules/ at the top and the
# server entrypoint under apps/claw-frontend/.
COPY --from=builder /app/apps/claw-frontend/.next/standalone ./
COPY --from=builder /app/apps/claw-frontend/.next/static ./apps/claw-frontend/.next/static
COPY --from=builder /app/apps/claw-frontend/public ./apps/claw-frontend/public

# Next.js writes its fetch, image and ISR cache here at runtime. It is the only directory of the build
# output the unprivileged user may write; the server code stays read-only.
RUN mkdir -p ./apps/claw-frontend/.next/cache \
  && chown nextjs:nextjs ./apps/claw-frontend/.next/cache

USER nextjs
EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "apps/claw-frontend/server.js"]

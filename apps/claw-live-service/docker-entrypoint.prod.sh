#!/bin/sh
# live-service production entrypoint: one image, two containers (Highlight Studio).
#
#   LIVE_ROLE=api               the HTTP API and Live Intelligence (container live-service)
#   LIVE_ROLE=highlight-worker  the Highlight Studio engine (container highlight-worker)
#   LIVE_ROLE=all               everything in one process (development)
#   LIVE_ROLE unset             the service's own default: api
#
# Migrations and seeds belong to the API container: api, all or unset hands over to the generic
# Prisma entrypoint (migrate deploy, optional seed, then node). The worker must never migrate or seed:
# two containers racing `prisma7 migrate deploy` and the seeders on every deploy is how a half-applied
# migration happens, and the worker parses untrusted media, so it gets nothing it does not need. It
# starts the same node process and waits for the tables live-service creates.
set -e

cd /app

case "${LIVE_ROLE:-}" in
  highlight-worker)
    echo "[live-entrypoint] LIVE_ROLE=highlight-worker: no migrations and no seeds (live-service runs them)"
    exec node dist/main.js
    ;;
  api | all | '')
    exec sh /app/docker-entrypoint.prod.sh
    ;;
  *)
    echo "[live-entrypoint] unknown LIVE_ROLE '${LIVE_ROLE}' (expected api, highlight-worker or all); refusing to start"
    exit 64
    ;;
esac

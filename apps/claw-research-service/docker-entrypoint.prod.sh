#!/bin/sh
# research-service production entrypoint: one image, two containers (deep research worker).
#
#   RESEARCH_ROLE=api     the HTTP API and the housekeeping loops (container research-service)
#   RESEARCH_ROLE=worker  the deep research job worker, no server (container research-worker)
#   RESEARCH_ROLE=all     everything in one process (development)
#   RESEARCH_ROLE unset   refused by the service itself in production (AppConfig), so a deploy can never
#                         leave jobs with no runner or with two kinds of runner
#
# Migrations and seeds belong to the API container: api, all or unset hands over to the generic Prisma
# entrypoint (migrate deploy, optional seed, then node). The worker must never migrate: two containers
# racing `prisma7 migrate deploy` on every deploy is how a half-applied migration happens. It starts the same
# node process; compose starts it only after research-service is healthy, so the tables exist.
set -e

cd /app

case "${RESEARCH_ROLE:-}" in
  worker)
    echo "[research-entrypoint] RESEARCH_ROLE=worker: no migrations and no seeds (research-service runs them)"
    exec node dist/main.js
    ;;
  api | all | '')
    exec sh /app/docker-entrypoint.prod.sh
    ;;
  *)
    echo "[research-entrypoint] unknown RESEARCH_ROLE '${RESEARCH_ROLE}' (expected api, worker or all); refusing to start"
    exit 64
    ;;
esac

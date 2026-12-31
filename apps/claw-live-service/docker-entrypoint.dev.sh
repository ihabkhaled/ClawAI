#!/bin/sh
set -e
# Migrations and seeds belong to the API container (LIVE_ROLE api, all or unset, which the service
# treats as api; development runs all). A highlight-worker never migrates or seeds: it waits for the
# tables (docker-entrypoint.prod.sh is the production twin of this rule). Anything else is a typo and
# refuses to start.
case "${LIVE_ROLE:-}" in
  highlight-worker)
    echo "[entrypoint] LIVE_ROLE=highlight-worker: no migrations and no seeds"
    MIGRATE_AND_SEED=0
    ;;
  api | all | '')
    MIGRATE_AND_SEED=1
    ;;
  *)
    echo "[entrypoint] unknown LIVE_ROLE '${LIVE_ROLE}' (expected api, highlight-worker or all); refusing to start"
    exit 64
    ;;
esac
npm run prisma:generate
if [ "$MIGRATE_AND_SEED" = "1" ]; then
  # invariant(bootstrap): shell retry count and delay mirror scripts/docker-entrypoint.prod.sh; Postgres may still be booting.
  attempt=1
  max_attempts=10
  until npx prisma7 migrate deploy 2>&1; do
    if [ "$attempt" -ge "$max_attempts" ]; then
      echo "[entrypoint] migrate deploy failed after ${max_attempts} attempts — exiting"
      exit 1
    fi
    echo "[entrypoint] migrate deploy attempt ${attempt} failed, retrying in 3s..."
    attempt=$((attempt + 1))
    sleep 3
  done
fi
rm -rf dist/generated/prisma
mkdir -p dist/generated/prisma
cp -R src/generated/prisma/. dist/generated/prisma/
if [ "$MIGRATE_AND_SEED" = "1" ]; then
  node prisma/seeders/live-policy.seeder.cjs || echo "[entrypoint] live policy seed reported a non-zero exit (continuing)"
fi
exec npm run dev

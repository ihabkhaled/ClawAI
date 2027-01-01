#!/bin/sh
# Generic production entrypoint for Prisma-using NestJS services: migrate, optionally seed, start.
#
# Why this exists: with a bare `CMD ["node", "dist/main.js"]` no migration ran on first boot and the
# service crash-looped with `relation "public.<table>" does not exist`. This script is copied into every
# Prisma-using production image and used as the CMD.
#
# tools/prisma/migrate-service.mjs decides what the database needs: a database made by Prisma 7 is signed
# once and then migrated, an empty or Prisma 8 database is migrated. Images ship no npm (ADR-246), and the
# Prisma commands come from the image's own node_modules, so nothing here can download another version.
set -e

cd /app

# The Prisma command line sends usage data unless told not to. A production server never does.
export PRISMA_DISABLE_TELEMETRY=1

echo "[entrypoint] migrating the database..."
# Migrations can fail on a brand-new install if Postgres is still
# booting. Retry a few times before giving up.
attempt=1
max_attempts=10
until node tools/prisma/migrate-service.mjs; do
  # 2: the database is in a state no retry can change; the line above says what to do.
  if [ "$?" -eq 2 ]; then
    echo "[entrypoint] migration refused — exiting"
    exit 1
  fi
  if [ "$attempt" -ge "$max_attempts" ]; then
    echo "[entrypoint] migration failed after ${max_attempts} attempts — exiting"
    exit 1
  fi
  echo "[entrypoint] migration attempt ${attempt} failed, retrying in 3s..."
  attempt=$((attempt + 1))
  sleep 3
done
echo "[entrypoint] migrations applied"

if [ "${SEED_ON_START:-false}" = "true" ]; then
  # package.json's `seed` script is the one place that names the seed file.
  SEED_COMMAND=$(node -p "require('./package.json').scripts.seed ?? ''")
  if [ -n "$SEED_COMMAND" ]; then
    echo "[entrypoint] seeding..."
    # Seed is idempotent (admin user upsert) — failures here shouldn't
    # block startup, but we want them in the logs.
    sh -c "$SEED_COMMAND" || echo "[entrypoint] seed reported a non-zero exit (continuing)"
  fi
fi

echo "[entrypoint] exec node dist/main.js"
exec node dist/main.js

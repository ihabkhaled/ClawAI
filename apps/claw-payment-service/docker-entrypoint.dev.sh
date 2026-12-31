#!/bin/sh
set -e
echo "Generating Prisma client..."
npm run prisma:generate
echo "Running database migrations..."
# The migration step is idempotent: it consults Prisma's ledger
# and applies only what is unapplied. Restarting the container therefore
# applies nothing new. Concurrent replicas are serialized by the advisory lock
# taken in ReleaseBootstrapService before any versioned data seeder runs.
# invariant(bootstrap): shell retry count and delay mirror scripts/docker-entrypoint.prod.sh; Postgres may still be booting.
attempt=1
max_attempts=10
until npm run migrate 2>&1; do
  if [ "$attempt" -ge "$max_attempts" ]; then
    echo "[entrypoint] migration failed after ${max_attempts} attempts — exiting"
    exit 1
  fi
  echo "[entrypoint] migration attempt ${attempt} failed, retrying in 3s..."
  attempt=$((attempt + 1))
  sleep 3
done
echo "Starting dev server (tsgo --watch + tsc-alias --watch + nodemon)..."
exec npm run dev

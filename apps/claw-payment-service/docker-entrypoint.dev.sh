#!/bin/sh
set -e
echo "Generating Prisma client..."
npx prisma7 generate 2>/dev/null || true
echo "Running database migrations..."
# `prisma7 migrate deploy` is idempotent: it consults the _prisma_migrations
# ledger and applies only what is unapplied. Restarting the container therefore
# applies nothing new. Concurrent replicas are serialized by the advisory lock
# taken in ReleaseBootstrapService before any versioned data seeder runs.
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
echo "Copying generated Prisma client to dist..."
# Replace the compiled copy outright. `cp -r SRC DEST` copies INTO DEST once
# DEST exists, so on every restart after the first it left the real index.js
# frozen and grew a nested prisma/ instead — a schema enum added later was
# then missing at runtime while src/ looked correct. Copying the CONTENTS of
# a freshly emptied directory behaves the same on first run and on restart.
rm -rf dist/generated/prisma
mkdir -p dist/generated/prisma
cp -R src/generated/prisma/. dist/generated/prisma/
echo "Starting dev server (tsgo --watch + tsc-alias --watch + nodemon)..."
exec npm run dev

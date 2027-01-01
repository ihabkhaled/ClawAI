#!/usr/bin/env bash
# Fails when a built image holds the old Prisma 7 history or any Prisma 7 migration file outside node_modules
# (ADR-360). Reads an exported filesystem: nothing in the image runs, so it needs no shell there.
#   bash tools/docker/check-image-has-no-old-migrations.sh <image>
set -euo pipefail

image="${1:?name the image}"
container="$(docker create "$image" true)"
listing="$(mktemp)"
trap 'docker rm -f "$container" >/dev/null; rm -f "$listing"' EXIT

docker export "$container" | tar -t >"$listing"
found="$(grep -E '(^|/)([^/]*prisma7-migrations|migration_lock\.toml|migration\.sql)/?$|prisma7-migrations/' "$listing" |
  grep -vE '(^|/)node_modules/' || true)"

if [ -n "$found" ]; then
  echo "::error title=Old migrations in an image::$image carries Prisma 7 history; see .dockerignore"
  head -n 20 <<<"$found"
  exit 1
fi
echo "$image: no old Prisma 7 history among $(wc -l <"$listing") files"

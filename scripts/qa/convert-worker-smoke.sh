#!/usr/bin/env bash
# Runs every conversion engine once, with its real programs, inside a built worker image: the limits and the
# lockdown of docker/docker-compose.prod.services.yml (the flags are held equal by
# tools/__tests__/convert-worker-compose.test.mjs) and no network at all. Used by the image job of CI and by hand:
#
#   docker build --build-arg NODE_VERSION=$(cat .nvmrc) -f apps/claw-convert-worker/Dockerfile -t claw-convert-worker:smoke .
#   bash scripts/qa/convert-worker-smoke.sh claw-convert-worker:smoke
set -euo pipefail

image="${1:?usage: convert-worker-smoke.sh <image>}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
name="claw-convert-smoke-$$"
# Git Bash would rewrite /tmp and /app into Windows paths.
export MSYS_NO_PATHCONV=1

cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$name" --init --read-only --tmpfs /tmp:size=512m,mode=1777 \
  --cpus 2 --memory 2g --memory-swap 2g --pids-limit 256 \
  --cap-drop ALL --security-opt no-new-privileges:true --network none "$image" >/dev/null

healthy=0
for _ in $(seq 1 30); do
  if docker exec "$name" node -e "fetch('http://127.0.0.1:4023/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
    healthy=1
    break
  fi
  sleep 1
done
if [ "$healthy" != "1" ]; then
  docker logs "$name" >&2
  echo "the worker never answered its health check" >&2
  exit 1
fi

status=0
docker exec -i -w /app "$name" node --input-type=module - \
  <"$root/apps/claw-convert-worker/scripts/smoke.mjs" || status=$?

# A job killed for memory can still leave the smoke green (the engine answers an honest error elsewhere).
peak="$(docker exec "$name" cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo 0)"
kills="$(docker exec "$name" sed -n 's/^oom_kill //p' /sys/fs/cgroup/memory.events 2>/dev/null || echo 0)"
echo "peak memory: $((${peak:-0} / 1048576)) MiB, OOM kills: ${kills:-0}"
if [ "${kills:-0}" != "0" ]; then
  echo "the kernel killed a process of the worker" >&2
  exit 1
fi
exit "$status"

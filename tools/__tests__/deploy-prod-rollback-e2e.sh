#!/usr/bin/env bash
# =============================================================================
# Rehearsal: a failed deployment puts the previous images back
# =============================================================================
# Runs the REAL scripts/deploy-prod.sh in a throwaway git repository against a
# throwaway compose project whose services can be made deliberately unhealthy:
# first deployment, several services at once, a scaled service, a failed build,
# a service that was already broken, and a release that applied a migration.
#
# Two engines, the same assertions:
#   bash tools/__tests__/deploy-prod-rollback-e2e.sh
#       a REAL Docker daemon (tiny alpine images, about three minutes)
#   CLAW_ROLLBACK_REHEARSAL_FAKE=1 bash tools/__tests__/deploy-prod-rollback-e2e.sh
#       a fake daemon, no Docker needed; this is what CI runs
#       (tools/__tests__/deploy-prod.test.mjs)
#
# With a real daemon it cannot touch another stack:
#   * the copy of the deployer it runs has its compose project renamed to
#     claw-rbproof-<pid>, and the rehearsal refuses to start if that rename did
#     not apply;
#   * a `docker` wrapper on PATH swallows `builder prune` and `image prune` (the
#     deployer bounds the build cache and removes dangling images, which are the
#     developer's) and the bare `docker ps` the deployer
#     uses to find a running auth-service to notify. The rehearsal refuses to
#     start if the wrapper is not first on PATH.
# Everything it creates (containers, network, images, files) is removed on exit.
# =============================================================================

set -uo pipefail

unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR \
  GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_NAMESPACE \
  GIT_CEILING_DIRECTORIES GIT_CONFIG GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM
unset COMPOSE_PROFILES COMPOSE_PROJECT_NAME COMPOSE_FILE
# Release backups are rehearsed in deploy-prod-e2e.sh; this one never runs the host's backup tool.
export CLAW_DEPLOY_BACKUP_CONF_DIR=/nonexistent/claw-backup

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

FAKE="${CLAW_ROLLBACK_REHEARSAL_FAKE:-0}"
REAL_DOCKER=''
if [ "$FAKE" != "1" ]; then
  REAL_DOCKER="$(command -v docker)" || { echo "docker is required"; exit 2; }
  "$REAL_DOCKER" version >/dev/null 2>&1 || { echo "the Docker daemon is not reachable"; exit 2; }
fi

PROJECT="claw-rbproof-$$"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/claw-rollback-proof.XXXXXXXX")" || exit 2
# A drive path on Git Bash, so docker.exe and git agree on it.
command -v cygpath >/dev/null 2>&1 && WORK="$(cygpath -m "$WORK")"
SRC="$WORK/src"
PROD="$WORK/prod"
ORIGIN="$WORK/origin.git"
DEPLOYER="$WORK/deployer/deploy-prod.sh"

remove_everything() {
  local ids
  ids="$("$REAL_DOCKER" ps -aq --filter "label=com.docker.compose.project=$PROJECT")"
  # shellcheck disable=SC2086
  [ -n "$ids" ] && "$REAL_DOCKER" rm -f $ids >/dev/null
  ids="$("$REAL_DOCKER" network ls -q --filter "label=com.docker.compose.project=$PROJECT")"
  # shellcheck disable=SC2086
  [ -n "$ids" ] && "$REAL_DOCKER" network rm $ids >/dev/null
  ids="$("$REAL_DOCKER" images --format '{{.Repository}}:{{.Tag}}' | grep "^$PROJECT-" || true)"
  # shellcheck disable=SC2086
  [ -n "$ids" ] && "$REAL_DOCKER" rmi -f $ids >/dev/null
  # -a: a replaced image is untagged, and some Docker versions hide it otherwise.
  ids="$("$REAL_DOCKER" images -a -q --filter "label=claw.rbproof=$PROJECT" | sort -u)"
  # shellcheck disable=SC2086
  [ -n "$ids" ] && "$REAL_DOCKER" rmi -f $ids >/dev/null 2>&1
  rm -rf "${WORK:?}"
}
trap remove_everything EXIT
# A caller's timeout must still clean up: bash skips the EXIT trap when it dies
# from a signal it does not trap.
trap 'exit 143' TERM INT HUP

PASS=0
FAIL=0
ok() {
  PASS=$((PASS + 1))
  printf '  ok   %s\n' "$1"
}
bad() {
  FAIL=$((FAIL + 1))
  printf '  FAIL %s\n' "$1"
  [ -n "${2:-}" ] && printf '%s\n' "$2" | sed 's/^/       /'
}
assert_equals() {
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "expected: $3"$'\n'"actual:   $2"; fi
}
assert_contains() {
  case "$2" in
    *"$3"*) ok "$1" ;;
    *) bad "$1" "expected to contain: $3"$'\n'"actual:"$'\n'"$2" ;;
  esac
}

# ─── The fake daemon: images are directories, tags and containers are files ──
if [ "$FAKE" = "1" ]; then
  export FAKE_STATE="$WORK/fake/state"
  mkdir -p "$FAKE_STATE/images" "$FAKE_STATE/tags" "$FAKE_STATE/containers"
  REAL_DOCKER="$WORK/fake/docker"
  cat >"$REAL_DOCKER" <<'FAKEDOCKER'
#!/usr/bin/env bash
S="${FAKE_STATE:?}"
next_id() {
  local n
  n=$(($(cat "$S/counter" 2>/dev/null || printf 100) + 1))
  printf '%s\n' "$n" >"$S/counter"
  printf '%s' "$n"
}
tag_file() {
  local name="$1"
  case "$name" in *:*) ;; *) name="$name:latest" ;; esac
  printf '%s/tags/%s' "$S" "${name/:/__}"
}
resolve() {
  case "$1" in
    img-*) [ -d "$S/images/$1" ] && printf '%s\n' "$1" ;;
    *) cat "$(tag_file "$1")" 2>/dev/null ;;
  esac
}
containers_of() {
  local file service
  for file in "$S"/containers/*; do
    [ -f "$file" ] || continue
    read -r service _ <"$file"
    [ "$service" = "$1" ] && printf '%s\n' "${file##*/}"
  done
}
image_of() {
  local image
  read -r _ image <"$S/containers/$1"
  printf '%s' "$image"
}
remove_container() { rm -f "${S:?}/containers/${1:?}"; }

case "${1:-}" in
  version | builder | network | images | rmi) exit 0 ;;
  ps)
    for argument in "$@"; do
      case "$argument" in
        label=com.docker.compose.service=*) containers_of "${argument##*=}" ;;
      esac
    done
    exit 0
    ;;
  rm)
    shift
    for argument in "$@"; do
      [ "$argument" = -f ] || remove_container "$argument"
    done
    ;;
  tag)
    id="$(resolve "$2")"
    [ -n "$id" ] || exit 1
    printf '%s\n' "$id" >"$(tag_file "$3")"
    ;;
  image)
    id="$(resolve "${!#}")"
    [ -n "$id" ] || exit 1
    printf '%s\n' "$id"
    ;;
  inspect)
    cid="${!#}"
    [ -f "$S/containers/$cid" ] || exit 1
    case "$3" in
      *'{{.Image}}'*) printf '%s\n' "$(image_of "$cid")" ;;
      *RestartCount*) printf '0\n' ;;
      *)
        if grep -q '^healthy' "$S/images/$(image_of "$cid")/state"; then
          printf 'healthy\n'
        else
          printf 'unhealthy\n'
        fi
        ;;
    esac
    ;;
  logs) cat "$S/images/$(image_of "${!#}")/boot.log" ;;
  exec) cat "$S/images/$(image_of "$2")/state" ;;
  compose)
    shift
    project='' compose_file=''
    while [ $# -gt 0 ]; do
      case "$1" in
        -p) project="$2" && shift 2 ;;
        -f)
          case "$2" in *databases*) ;; *) compose_file="$2" ;; esac
          shift 2
          ;;
        --env-file | --parallel) shift 2 ;;
        *) break ;;
      esac
    done
    verb="${1:-}"
    shift
    case "$verb" in
      build)
        service="${!#}"
        source_dir="${compose_file%/docker/*}/apps/claw-$service"
        grep -q '^RUN false' "$source_dir/Dockerfile" && exit 1
        id="img-$(next_id)"
        mkdir "$S/images/$id"
        cp "$source_dir/state" "$source_dir/boot.log" "$S/images/$id/"
        printf '%s\n' "$id" >"$(tag_file "$project-$service")"
        ;;
      up)
        recreate=changed
        services=()
        for argument in "$@"; do
          case "$argument" in
            --no-recreate) recreate=never ;;
            --force-recreate) recreate=always ;;
            -*) ;;
            *) services+=("$argument") ;;
          esac
        done
        for service in "${services[@]}"; do
          image="$(resolve "$project-$service")"
          [ -n "$image" ] || exit 1
          replicas=1
          [ "$service" = chat ] && replicas=4
          for cid in $(containers_of "$service"); do
            if [ "$recreate" = always ] || { [ "$recreate" = changed ] && [ "$(image_of "$cid")" != "$image" ]; }; then
              remove_container "$cid"
            fi
          done
          count="$(containers_of "$service" | grep -c .)"
          while [ "$count" -lt "$replicas" ]; do
            printf '%s %s\n' "$service" "$image" >"$S/containers/ctr-$(next_id)"
            count=$((count + 1))
          done
        done
        ;;
      ps)
        case " $* " in
          *' -q '*) containers_of "${!#}" ;;
          *) printf 'NAME STATE\n' ;;
        esac
        ;;
      logs) printf '(fake logs)\n' ;;
    esac
    exit 0
    ;;
esac
FAKEDOCKER
  chmod +x "$REAL_DOCKER"
fi

# ─── The deployer under test, renamed to the throwaway project ───────────────
mkdir -p "$WORK/deployer" "$WORK/bin"
sed -e "s/^COMPOSE_PROJECT=\"claw\"\$/COMPOSE_PROJECT=\"$PROJECT\"/" \
  -e "s/^    -p claw\$/    -p $PROJECT/" \
  "$REPO_ROOT/scripts/deploy-prod.sh" | tr -d '\r' >"$DEPLOYER"
if grep -qE -- '^[[:space:]]*-p claw$|^COMPOSE_PROJECT="claw"$' "$DEPLOYER" || ! grep -q -- "$PROJECT" "$DEPLOYER"; then
  echo "refusing to run: the deployer's compose project could not be renamed away from 'claw'"
  exit 2
fi

cat >"$WORK/bin/docker" <<WRAPPER
#!/usr/bin/env bash
case "\${1:-} \${2:-}" in
  'builder prune' | 'image prune') exit 0 ;;
esac
[ "\${1:-}" = ps ] && exit 0
exec "$REAL_DOCKER" "\$@"
WRAPPER
chmod +x "$WORK/bin/docker"
# A PATH entry cannot hold a drive letter: its colon splits the list, and the
# wrapper is then silently skipped.
BIN="$WORK/bin"
command -v cygpath >/dev/null 2>&1 && BIN="$(cygpath -u "$BIN")"
if [ "$(PATH="$BIN:$PATH" bash -c 'command -v docker')" != "$BIN/docker" ]; then
  echo "refusing to run: the docker wrapper is not first on PATH"
  exit 2
fi

# ─── The throwaway repository ────────────────────────────────────────────────
git init --quiet --bare "$ORIGIN" || exit 2
git init --quiet "$SRC" || exit 2
git -C "$SRC" config user.email "rbproof@example.invalid"
git -C "$SRC" config user.name "rollback proof"
git -C "$SRC" config commit.gpgsign false
git -C "$SRC" config core.autocrlf false
mkdir -p "$SRC/docker" "$SRC/.ai/manifests" "$SRC/scripts"
printf '{"edges":[]}\n' >"$SRC/.ai/manifests/workspace-dependency-graph.json"
printf '{ "name": "rbproof", "version": "1.0.0" }\n' >"$SRC/package.json"

# web: one replica. chat: four, like production. worker: shares nothing, one replica.
{
  printf 'name: claw\nservices:\n'
  for service in web chat worker; do
    printf '  %s:\n    build:\n      context: ..\n      dockerfile: apps/claw-%s/Dockerfile\n' "$service" "$service"
    printf '    restart: unless-stopped\n    stop_grace_period: 1s\n    init: true\n'
    [ "$service" = chat ] && printf '    deploy:\n      replicas: 4\n'
    printf "    healthcheck:\n      test: ['CMD', 'grep', '-q', '^healthy', '/app/state']\n"
    printf '      interval: 1s\n      timeout: 3s\n      retries: 2\n      start_period: 0s\n'
  done
} >"$SRC/docker/docker-compose.prod.services.yml"
printf 'name: claw\nservices:\n  proofdb:\n    image: alpine:3.20\n' >"$SRC/docker/docker-compose.prod.databases.yml"

# write_service <service> <healthy|broken> <release label> [line printed at boot]
write_service() {
  mkdir -p "$SRC/apps/claw-$1"
  printf '%s %s\n' "$2" "$3" >"$SRC/apps/claw-$1/state"
  printf '%s\n' "${4:-booting}" >"$SRC/apps/claw-$1/boot.log"
  {
    printf 'FROM alpine:3.20\n'
    printf 'LABEL claw.rbproof=%s\n' "$PROJECT"
    printf 'COPY apps/claw-%s/state apps/claw-%s/boot.log /app/\n' "$1" "$1"
    printf 'CMD ["sh", "-c", "cat /app/boot.log; exec sleep 3600"]\n'
  } >"$SRC/apps/claw-$1/Dockerfile"
}
commit() {
  git -C "$SRC" add -A >/dev/null
  git -C "$SRC" commit --quiet --no-verify -m "$1" >/dev/null
  git -C "$SRC" push --quiet "$ORIGIN" HEAD:refs/heads/main >/dev/null 2>&1
  git -C "$SRC" rev-parse HEAD
}

deploy() {
  (
    cd "$PROD" &&
      PATH="$BIN:$PATH" CLAW_DEPLOY_ROOT="$PROD" CLAW_DEPLOY_HEALTH_TIMEOUT=60 \
        CLAW_DEPLOY_LOCK_WAIT=5 CLAW_LOCAL_AI=false CLAW_DEPLOY_TRIGGER=manual \
        bash "$DEPLOYER" "$1" 2>&1
  )
}

containers() {
  "$REAL_DOCKER" ps -aq --no-trunc --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=$1"
}
# "<count> <state>..." for every replica of a service, e.g. "healthy healthy".
health_of() {
  local cid out=''
  for cid in $(containers "$1"); do
    out="$out $("$REAL_DOCKER" inspect --format '{{.State.Health.Status}}' "$cid")"
  done
  printf '%s' "${out# }"
}
# The distinct images the replicas of a service run.
images_of() {
  local cid
  for cid in $(containers "$1"); do
    "$REAL_DOCKER" inspect --format '{{.Image}}' "$cid"
  done | sort -u | tr '\n' ' ' | sed 's/ $//'
}
latest_of() { "$REAL_DOCKER" image inspect --format '{{.Id}}' "$PROJECT-$1:latest" 2>/dev/null; }
releases_of() {
  local cid
  for cid in $(containers "$1"); do
    "$REAL_DOCKER" logs "$cid" >/dev/null 2>&1
    MSYS_NO_PATHCONV=1 "$REAL_DOCKER" exec "$cid" cat /app/state
  done | sort -u | tr '\n' ' ' | sed 's/ $//'
}
wait_all_healthy() {
  local i
  for i in $(seq 1 30); do
    case " $(health_of "$1") " in
      *starting* | *unhealthy*) sleep 1 ;;
      *) return 0 ;;
    esac
  done
}

echo "rollback rehearsal (compose project $PROJECT, $([ "$FAKE" = 1 ] && echo fake || echo real) Docker)"

# ─── 1. The very first deployment, with nothing to go back to ────────────────
write_service web healthy v0
write_service chat healthy v0
write_service worker broken v0
SHA_V0="$(commit 'v0: worker is broken from day one')"
git clone --quiet "$ORIGIN" "$PROD" >/dev/null 2>&1 || exit 2
git -C "$PROD" config core.autocrlf false
git -C "$PROD" checkout --quiet "$SHA_V0" || exit 2
case "$(git -C "$PROD" rev-parse --show-toplevel)" in
  *claw-rollback-proof*) ;;
  *)
    echo "refusing to run: $PROD is not the throwaway checkout"
    exit 2
    ;;
esac
printf 'CLAW_LOCAL_AI=false\n' >"$PROD/.env"

out="$(deploy "$SHA_V0")"
status=$?
echo "--- first deployment output ---"
printf '%s\n' "$out" | tail -n 25
echo "-------------------------------"
assert_equals "first deployment with a broken service exits non-zero" "$([ "$status" -ne 0 ] && echo nonzero || echo zero)" "nonzero"
assert_contains "it says there is no previous image to go back to" "$out" "NO PREVIOUS IMAGE (nothing to roll back to): web chat worker"
assert_equals "nothing is recorded as deployed" "$(cat "$PROD/.deploy/deployed-sha" 2>/dev/null || echo none)" "none"

# ─── 2. A good release: the version everything must come back to ─────────────
write_service worker healthy v1
write_service web healthy v1
write_service chat healthy v1
SHA_V1="$(commit 'v1: all good')"
out="$(deploy "$SHA_V1")"
status=$?
assert_equals "the good release succeeds" "$status" "0"
[ "$status" -ne 0 ] && printf '%s\n' "$out" | tail -n 40
assert_equals "web is healthy on v1" "$(health_of web)" "healthy"
assert_equals "chat runs four healthy replicas" "$(health_of chat)" "healthy healthy healthy healthy"
WEB_V1="$(latest_of web)"
CHAT_V1="$(latest_of chat)"
WORKER_V1="$(latest_of worker)"

# ─── 3. Several services at once, one single-replica service unhealthy ───────
# web is fine and applies a "migration"; worker is deliberately unhealthy.
write_service web healthy v2 'Applying migration `20261210000000_rbproof_column`'
write_service worker broken v2
mkdir -p "$SRC/apps/claw-web/prisma/migrations/20261210000000_rbproof_column"
printf 'ALTER TABLE t ADD COLUMN c int;\n' >"$SRC/apps/claw-web/prisma/migrations/20261210000000_rbproof_column/migration.sql"
SHA_V2="$(commit 'v2: web fine with a migration, worker broken')"
out="$(deploy "$SHA_V2")"
status=$?
echo "--- failed release output ---"
printf '%s\n' "$out" | sed -n '/DEPLOYMENT FAILED/,$p'
echo "-----------------------------"
wait_all_healthy worker
wait_all_healthy web
assert_equals "the failed release exits non-zero" "$([ "$status" -ne 0 ] && echo nonzero || echo zero)" "nonzero"
assert_equals "worker is healthy again" "$(health_of worker)" "healthy"
assert_equals "worker runs the v1 image" "$(images_of worker)" "$WORKER_V1"
assert_equals "worker:latest is the v1 image again" "$(latest_of worker)" "$WORKER_V1"
assert_equals "web (same release, was healthy) is back on v1 too" "$(releases_of web)" "healthy v1"
assert_equals "web:latest is the v1 image again" "$(latest_of web)" "$WEB_V1"
assert_equals "chat was not part of the release" "$(images_of chat)" "$CHAT_V1"
assert_contains "the output names what was rolled back" "$out" "Rolled back to the previous image and healthy: web worker"
assert_contains "the output says the migration ran" "$out" "DATABASE MIGRATIONS RAN"
assert_contains "and names it" "$out" "web: 20261210000000_rbproof_column"
assert_contains "and that it was not reversed" "$out" "NOT reversed"
assert_equals "the recorded SHA is still v1" "$(cat "$PROD/.deploy/deployed-sha")" "$SHA_V1"
assert_contains "the status is failed" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'
assert_equals "no temporary compose file is left behind" "$(ls -A "$PROD/docker" | grep -c rollback || true)" "0"

# A later recreate (or an operator's `up`) must start the working image.
"$REAL_DOCKER" compose -p "$PROJECT" -f "$PROD/docker/docker-compose.prod.services.yml" --env-file "$PROD/.env" \
  up -d --no-build --force-recreate worker >/dev/null 2>&1
sleep 3
wait_all_healthy worker
assert_equals "a later recreate starts the working image" "$(releases_of worker)" "healthy v1"

# ─── 4. The scaled service ───────────────────────────────────────────────────
git -C "$SRC" rm -r --quiet apps/claw-web/prisma >/dev/null
write_service web healthy v1
write_service worker healthy v1
write_service chat broken v3
SHA_V3="$(commit 'v3: chat broken')"
out="$(deploy "$SHA_V3")"
status=$?
echo "--- failed scaled release output ---"
printf '%s\n' "$out" | sed -n '/DEPLOYMENT FAILED/,$p'
echo "------------------------------------"
wait_all_healthy chat
assert_equals "the broken scaled release exits non-zero" "$([ "$status" -ne 0 ] && echo nonzero || echo zero)" "nonzero"
assert_equals "chat has four healthy replicas" "$(health_of chat)" "healthy healthy healthy healthy"
assert_equals "every chat replica runs the v1 image" "$(images_of chat)" "$CHAT_V1"
assert_equals "chat:latest is the v1 image again" "$(latest_of chat)" "$CHAT_V1"

# ─── 5. A build that fails after another image was already rebuilt ───────────
write_service chat healthy v4
write_service web healthy v4
write_service worker healthy v4
printf 'RUN false\n' >>"$SRC/apps/claw-worker/Dockerfile"
SHA_V4="$(commit 'v4: worker does not build')"
web_containers_before="$(containers web)"
out="$(deploy "$SHA_V4")"
status=$?
assert_equals "the failed build exits non-zero" "$([ "$status" -ne 0 ] && echo nonzero || echo zero)" "nonzero"
assert_equals "the rebuilt web:latest is put back" "$(latest_of web)" "$WEB_V1"
assert_equals "the rebuilt chat:latest is put back" "$(latest_of chat)" "$CHAT_V1"
assert_equals "no container is replaced after a failed build" "$(containers web)" "$web_containers_before"

# ─── 6. A service that was already broken before the deployment ──────────────
# Someone left a broken worker running. It must not become "the previous
# version": the image an earlier deployment kept is what comes back.
write_service worker broken by-hand
compose_by_hand() {
  "$REAL_DOCKER" compose -p "$PROJECT" -f "$SRC/docker/docker-compose.prod.services.yml" "$@" >/dev/null 2>&1
}
compose_by_hand build worker
compose_by_hand up -d --no-build --force-recreate worker
write_service worker broken v5
SHA_V5="$(commit 'v5: worker builds, and is still broken')"
out="$(deploy "$SHA_V5")"
status=$?
wait_all_healthy worker
assert_equals "the release over a broken service exits non-zero" "$([ "$status" -ne 0 ] && echo nonzero || echo zero)" "nonzero"
assert_contains "it says it uses the image an earlier deployment kept" "$out" "kept by an earlier deployment"
assert_equals "worker comes back healthy on the last good release" "$(releases_of worker)" "healthy v1"

# ─── 7. A service that is NEW in the failed release ──────────────────────────
# The previous compose file does not define it, so `up` cannot recreate it. The way back is to remove the
# containers this release created for it (and only those), reported as removed, not as a failed rollback.
write_service web healthy v1
write_service worker healthy v1
write_service chat healthy v1
write_service extra healthy v7
{
  printf '  extra:\n    build:\n      context: ..\n      dockerfile: apps/claw-extra/Dockerfile\n'
  printf '    restart: unless-stopped\n    stop_grace_period: 1s\n    init: true\n'
  printf "    healthcheck:\n      test: ['CMD', 'grep', '-q', '^healthy', '/app/state']\n"
  printf '      interval: 1s\n      timeout: 3s\n      retries: 2\n      start_period: 0s\n'
} >>"$SRC/docker/docker-compose.prod.services.yml"
write_service web broken v7
SHA_V7="$(commit 'v7: a new service, and web broken')"
out="$(deploy "$SHA_V7")"
status=$?
echo "--- failed release with a new service output ---"
printf '%s\n' "$out" | sed -n '/ROLLING BACK/,$p'
echo "------------------------------------------------"
assert_equals "the release with a new service and a broken web exits non-zero" "$([ "$status" -ne 0 ] && echo nonzero || echo zero)" "nonzero"
assert_equals "the new service's containers are removed" "$(containers extra)" ""
assert_contains "it says the service is new in this release and was removed" "$out" "the containers it created were removed: extra"
assert_equals "it does not call that a failed rollback" "$(printf '%s' "$out" | grep -c 'ROLLBACK FAILED' || true)" "0"
assert_equals "it does not claim there is no previous image for it" "$(printf '%s' "$out" | grep -c 'NO PREVIOUS IMAGE.*extra' || true)" "0"
wait_all_healthy web
assert_equals "web is back on v1" "$(releases_of web)" "healthy v1"
assert_equals "the other services are back and healthy" "$(releases_of chat)" "healthy v1"

printf '\n%s passed, %s failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]

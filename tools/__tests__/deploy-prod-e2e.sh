#!/usr/bin/env bash
# =============================================================================
# Sandboxed end-to-end rehearsal for scripts/deploy-prod.sh
# =============================================================================
# Builds a throwaway git repository with a fake origin and a stub `docker`
# binary, then drives the real deployment script through every branch that
# needs git or Docker: first deployment, selective deployment, no-op,
# invalid/unknown SHA, dirty tree, build failure, health failure, the rollback
# guard, the deploy lock, and exact-SHA checkout.
#
# Nothing here touches a real Docker daemon, a real registry, or the production
# host: `docker` is a shell stub on PATH and every path lives under a temp dir.
#
# Driven by tools/__tests__/deploy-prod.test.mjs; runnable directly:
#   bash tools/__tests__/deploy-prod-e2e.sh
# =============================================================================

set -uo pipefail

# Detach from any inherited git environment BEFORE the first git call.
#
# git exports GIT_DIR, GIT_INDEX_FILE and friends to the hooks it runs, and
# those variables outrank `git -C <dir>`. In a normal checkout the exported
# GIT_DIR is the relative '.git', which combined with -C happens to resolve
# inside the sandbox and looks harmless. In a linked worktree
# (`git worktree add`) git must export an ABSOLUTE GIT_DIR — and then every
# `git -C "$SRC"` below operates on the developer's real worktree instead:
# this rehearsal's fake 'base', 'payment only', 'docs only' and 'shared-auth
# change' commits land on their branch and its index is replaced with the
# sandbox's handful of files.
#
# So the sandbox must own its git environment outright, whether this runs from
# a shell, from a pre-push hook, or from a hook inside a worktree.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR \
  GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_NAMESPACE \
  GIT_CEILING_DIRECTORIES GIT_CONFIG GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
DEPLOY_SCRIPT="$REPO_ROOT/scripts/deploy-prod.sh"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/claw-deploy-e2e.XXXXXXXX")"
trap 'rm -rf "$WORK"' EXIT

PASS=0
FAIL=0

ok() {
  PASS=$((PASS + 1))
  printf '  ok   %s\n' "$1"
}

bad() {
  FAIL=$((FAIL + 1))
  printf '  FAIL %s\n' "$1"
  if [ -n "${2:-}" ]; then
    printf '%s\n' "$2" | sed 's/^/       /'
  fi
}

# A stub that outlives its deployment holds the caller's stdout pipe open and
# stalls spawnSync for its whole sleep, so any leak fails here, fast.
assert_no_stray_sleep() {
  local label="$1" strays
  strays="$(ps -eo args= 2>/dev/null | grep -c '^sleep 120$' || true)"
  assert_equals "$label leaves no stray stub process" "${strays:-0}" "0"
}

assert_contains() {
  case "$2" in
    *"$3"*) ok "$1" ;;
    *) bad "$1" "expected to contain: $3"$'\n'"actual:"$'\n'"$2" ;;
  esac
}

assert_not_contains() {
  case "$2" in
    *"$3"*) bad "$1" "expected NOT to contain: $3"$'\n'"actual:"$'\n'"$2" ;;
    *) ok "$1" ;;
  esac
}

assert_equals() {
  if [ "$2" = "$3" ]; then
    ok "$1"
  else
    bad "$1" "expected: $3"$'\n'"actual:   $2"
  fi
}

# ─── Stub docker ─────────────────────────────────────────────────────────────
STUB_BIN="$WORK/bin"
mkdir -p "$STUB_BIN"
cat >"$STUB_BIN/docker" <<'STUB'
#!/usr/bin/env bash
# Records every invocation and answers just enough for deploy-prod.sh.
printf '%s\n' "$*" >>"$CLAW_STUB_LOG"
case "${1:-}" in
  version) exit 0 ;;
  ps)
    # A database container older than its definition: it exists, and `inspect` answers with another hash.
    if [ "${CLAW_STUB_DB_DRIFT:-0}" = "1" ]; then printf 'cid-database\n'; fi
    exit 0
    ;;
  image)
    # A prune that never returns, so an abort in the middle of it can be rehearsed.
    if [ "${2:-}" = "prune" ] && [ "${CLAW_STUB_PRUNE_HANG:-0}" = "1" ]; then exec sleep 120; fi
    exit 0
    ;;
  inspect)
    # CLAW_STUB_UNHEALTHY_CID=<id>: only the container whose id contains it is unhealthy (a service's id is
    # `cid-<service>`), so one sidecar can fail while the rest are healthy.
    if [ -n "${CLAW_STUB_UNHEALTHY_CID:-}" ] && [[ "$*" == *"${CLAW_STUB_UNHEALTHY_CID}"* ]]; then
      printf 'unhealthy\n'
    else
      printf '%s\n' "${CLAW_STUB_HEALTH:-healthy}"
    fi
    exit 0
    ;;
  exec)
    # The scanner's signature-age check (`find ... daily.c* -mtime -2`) prints the fresh file it found; nothing
    # printed means stale. CLAW_STUB_SIGS_STALE=1 stands in for a scanner whose signatures stopped updating.
    if [[ "$*" == *" find "* ]] && [ "${CLAW_STUB_SIGS_STALE:-0}" != "1" ]; then
      printf '/var/lib/clamav/daily.cld\n'
    fi
    exit 0
    ;;
  compose)
    shift
    while [ $# -gt 0 ]; do
      case "$1" in
        --env-file | --parallel | -p | -f) shift 2 ;;
        *) break ;;
      esac
    done
    case "${1:-}" in
      version) exit 0 ;;
      config)
        if [ "${CLAW_STUB_DB_DRIFT:-0}" = "1" ]; then printf 'mongodb wanted-hash\nclamav wanted-hash\n'; fi
        exit 0
        ;;
      build)
        if [ "${CLAW_STUB_BUILD_FAIL:-0}" = "1" ]; then exit 1; fi
        # Stands in for a wedged BuildKit step: no output, no exit, no worker.
        if [ "${CLAW_STUB_BUILD_HANG:-0}" = "1" ]; then exec sleep 120; fi
        # BuildKit stalls AFTER printing a line (the 2026-10-14 unpack hang).
        # CLAW_STUB_BUILD_STALL=N stalls the first N builds, then builds normally.
        if [ -n "${CLAW_STUB_BUILD_STALL:-}" ]; then
          n="$(cat "$CLAW_STUB_LOG.stalls" 2>/dev/null || printf 0)"
          if [ "$n" -lt "$CLAW_STUB_BUILD_STALL" ]; then
            printf '%s\n' "$((n + 1))" >"$CLAW_STUB_LOG.stalls"
            printf '#36 unpacking to docker.io/library/claw-stub:latest\n'
            exec sleep 120
          fi
        fi
        exit 0
        ;;
      up)
        # Which compose profiles were live for this `up` — a profiled service
        # can only come into existence when its profile is active here.
        printf 'profiles=%s\n' "${COMPOSE_PROFILES:-}" >>"$CLAW_STUB_LOG"
        # Never reset: the last section reads every `up` of the whole rehearsal.
        printf '%s\n' "$*" >>"$CLAW_STUB_LOG.all-ups"
        if [ "${CLAW_STUB_UP_FAIL:-0}" = "1" ]; then exit 1; fi
        exit 0
        ;;
      ps)
        shift
        if [ "${1:-}" = "-a" ]; then shift; fi
        if [ "${1:-}" = "-q" ]; then
          printf 'cid-%s\n' "${2:-unknown}"
        else
          printf 'NAME STATE\n'
        fi
        exit 0
        ;;
      logs) printf '(stub logs)\n'; exit 0 ;;
      *) exit 0 ;;
    esac
    ;;
esac
exit 0
STUB
chmod +x "$STUB_BIN/docker"
export PATH="$STUB_BIN:$PATH"
export CLAW_STUB_LOG="$WORK/docker.log"
: >"$CLAW_STUB_LOG"

# ─── Fake production checkout ────────────────────────────────────────────────
ORIGIN="$WORK/origin.git"
SRC="$WORK/src"
PROD="$WORK/prod"

git init --quiet --bare "$ORIGIN"
git init --quiet "$SRC"
git -C "$SRC" config user.email "e2e@example.invalid"
git -C "$SRC" config user.name "deploy e2e"
git -C "$SRC" config commit.gpgsign false

mkdir -p "$SRC/docker" "$SRC/scripts" "$SRC/.ai/manifests" "$SRC/apps/claw-payment-service/src" \
  "$SRC/apps/claw-frontend/src" "$SRC/packages/shared-auth/src" "$SRC/docs" "$SRC/infra/nginx" \
  "$SRC/infra/vector" "$SRC/infra/clamav" "$SRC/apps/claw-live-service/src" "$SRC/apps/claw-file-service/src" \
  "$SRC/infra/clamav-fileservice" "$SRC/scripts/backup"

# The backup tool, faked: it records how the deployer called it in the docker log, so its place in the order of
# docker calls can be asserted. The real tool has its own tests.
cat >"$SRC/scripts/backup/claw-backup.sh" <<'BACKUP'
#!/usr/bin/env bash
printf 'backup %s\n' "$*" >>"$CLAW_STUB_LOG"
printf 'stub backup running\n'
[ -z "${CLAW_STUB_BACKUP_SLEEP:-}" ] || sleep "$CLAW_STUB_BACKUP_SLEEP"
[ "${CLAW_STUB_BACKUP_FAIL:-}" != "$2" ] || exit "${CLAW_STUB_BACKUP_EXIT:-1}"
exit 0
BACKUP

cp "$REPO_ROOT/docker/docker-compose.prod.services.yml" "$SRC/docker/"
# The REAL databases file: the deployer compares its clamav block between two commits.
cp "$REPO_ROOT/docker/docker-compose.prod.databases.yml" "$SRC/docker/"
cp "$REPO_ROOT/infra/clamav-fileservice/clamd.conf" "$SRC/infra/clamav-fileservice/"
cp "$REPO_ROOT/.ai/manifests/workspace-dependency-graph.json" "$SRC/.ai/manifests/"
cp "$DEPLOY_SCRIPT" "$SRC/scripts/deploy-prod.sh"
chmod +x "$SRC/scripts/deploy-prod.sh"
printf 'entry\n' >"$SRC/scripts/docker-entrypoint.prod.sh"
printf '{ "name": "claw-e2e", "version": "9.8.7" }\n' >"$SRC/package.json"
printf '{ "name": "@claw/shared-auth" }\n' >"$SRC/packages/shared-auth/package.json"
printf 'v1\n' >"$SRC/apps/claw-payment-service/src/main.ts"
printf 'v1\n' >"$SRC/apps/claw-frontend/src/page.tsx"
printf 'v1\n' >"$SRC/packages/shared-auth/src/index.ts"
printf 'v1\n' >"$SRC/docs/notes.md"
printf 'v1\n' >"$SRC/infra/nginx/locations.conf"
printf 'v1\n' >"$SRC/infra/vector/vector.yaml"
printf 'v1\n' >"$SRC/infra/clamav/clamd.conf"
printf 'v1\n' >"$SRC/apps/claw-live-service/src/main.ts"
printf 'v1\n' >"$SRC/apps/claw-file-service/src/main.ts"

# The price floor (docs/PRODUCTION_DEPLOYMENT.md, 2.5b): the real compose file names the floor services, so the fixture
# holds what a release of them must hold, and its floor commit is its own first one. The floor's own cases are in
# deploy-prod-rollback-e2e.sh and deploy-prod-price-floor.test.mjs.
for fence in \
  auth-service:src/modules/deep-research-allowance/constants/deep-research-price-policy.constants.ts \
  research-service:src/modules/deep-research/constants/deep-price-policy.constants.ts \
  chat-service:src/modules/chat-messages/utilities/deep-research-funding.utility.ts; do
  app="$SRC/apps/claw-${fence%%:*}"
  mkdir -p "$app/$(dirname "${fence#*:}")"
  printf '// fence\n' >"$app/${fence#*:}"
  printf 'FROM scratch\nLABEL claw.deep-research.price-rules="1"\n' >"$app/Dockerfile"
done
git -C "$SRC" add -A >/dev/null
git -C "$SRC" commit --quiet --no-verify -m "fences" >/dev/null
sed -i "s/^PRICE_FLOOR_COMMIT=.*/PRICE_FLOOR_COMMIT=\"$(git -C "$SRC" rev-parse HEAD)\"/" "$SRC/scripts/deploy-prod.sh"
git -C "$SRC" add -A >/dev/null
git -C "$SRC" commit --quiet --no-verify -m "base" >/dev/null
git -C "$SRC" remote add origin "$ORIGIN"
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_BASE="$(git -C "$SRC" rev-parse HEAD)"

commit_change() {
  local path="$1" message="$2"
  mkdir -p "$(dirname "$SRC/$path")"
  printf '%s\n' "$message" >>"$SRC/$path"
  git -C "$SRC" add -A >/dev/null
  git -C "$SRC" commit --quiet --no-verify -m "$message" >/dev/null
  git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
  git -C "$SRC" rev-parse HEAD
}

SHA_PAYMENT="$(commit_change apps/claw-payment-service/src/main.ts 'payment only')"
SHA_DOCS="$(commit_change docs/notes.md 'docs only')"
SHA_SHARED="$(commit_change packages/shared-auth/src/index.ts 'shared-auth change')"
SHA_SHIPPER="$(commit_change infra/vector/vector.yaml 'log shipper config')"

git clone --quiet "$ORIGIN" "$PROD" >/dev/null
git -C "$PROD" config user.email "e2e@example.invalid"
git -C "$PROD" config user.name "deploy e2e"
git -C "$PROD" checkout --quiet "$SHA_BASE"
printf 'CLAW_LOCAL_AI=false\nJWT_SECRET=not-a-real-secret\n' >"$PROD/.env"

export CLAW_DEPLOY_ROOT="$PROD"
export CLAW_DEPLOY_HEALTH_TIMEOUT=20
export CLAW_DEPLOY_LOCK_WAIT=5
export CLAW_LOCAL_AI=false
# Not installed until the release-backup section creates it, whatever this host has in /etc.
export CLAW_DEPLOY_BACKUP_CONF_DIR="$WORK/backup-conf"

deploy() {
  ( cd "$PROD" && bash "$PROD/scripts/deploy-prod.sh" "$@" 2>&1 )
}

deployed_sha() {
  cat "$PROD/.deploy/deployed-sha" 2>/dev/null || printf '<none>'
}

reset_docker_log() { : >"$CLAW_STUB_LOG"; }

echo "deploy-prod.sh end-to-end rehearsal"

# ─── Argument validation ─────────────────────────────────────────────────────
out="$(deploy 'not-a-sha')"
assert_contains "rejects a non-hex argument" "$out" "not a commit SHA"
out="$(deploy 'abc')"
assert_contains "rejects a too-short SHA" "$out" "not a commit SHA"
out="$(deploy "$SHA_BASE" "$SHA_PAYMENT")"
assert_contains "rejects more than one argument" "$out" "expected exactly one argument"
out="$(deploy 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef')"
assert_contains "rejects a well-formed but unknown SHA" "$out" "does not exist on origin"
assert_equals "unknown SHA leaves no deployment state" "$(deployed_sha)" "<none>"

# ─── Missing .env ────────────────────────────────────────────────────────────
mv "$PROD/.env" "$PROD/.env.hidden"
out="$(deploy "$SHA_PAYMENT")"
assert_contains "refuses to deploy without .env" "$out" ".env is missing"
mv "$PROD/.env.hidden" "$PROD/.env"

# ─── Dirty tracked working tree ──────────────────────────────────────────────
printf 'local hack\n' >>"$PROD/docs/notes.md"
out="$(deploy "$SHA_PAYMENT")"
assert_contains "refuses to deploy over tracked modifications" "$out" "dirty working tree"
assert_contains "names the dirty file" "$out" "docs/notes.md"
git -C "$PROD" checkout --quiet -- docs/notes.md

# Untracked host state must NOT count as dirt.
mkdir -p "$PROD/certs"
printf 'fake\n' >"$PROD/certs/claw.crt"

# ─── First deployment ────────────────────────────────────────────────────────
reset_docker_log
out="$(deploy "$SHA_BASE")"
assert_contains "first deployment reports no previous SHA" "$out" "first automated deployment"
assert_contains "first deployment succeeds" "$out" "Deployment successful"
assert_equals "first deployment records the SHA" "$(deployed_sha)" "$SHA_BASE"
assert_contains "first deployment records completed status" "$(cat "$PROD/.deploy/status.json")" '"state":"completed"'
assert_contains "deployment status records the target version" "$(cat "$PROD/.deploy/status.json")" '"version":"9.8.7"'
assert_equals "first deployment checks out the exact SHA" "$(git -C "$PROD" rev-parse HEAD)" "$SHA_BASE"
build_log="$(grep ' build ' "$CLAW_STUB_LOG" | sed 's/ build --pull / build /' || true)"
every_build_pulls="$(grep ' build ' "$CLAW_STUB_LOG" | grep -vc ' build --pull ' || true)"
assert_equals "every build asks for a fresh base image (--pull)" "${every_build_pulls:-0}" "0"
assert_contains "first deployment builds auth-service" "$build_log" "build auth-service"
assert_contains "first deployment builds the frontend" "$build_log" "build frontend"
builds_are_single_target="$(sed 's/ build --pull / build /' "$CLAW_STUB_LOG" | awk '/ build / { split($0, command, " build "); if (split(command[2], targets, " ") != 1) failed = 1; count++ } END { print (count > 0 && !failed) ? "yes" : "no" }')"
assert_equals "builds one service per Compose invocation" "$builds_are_single_target" "yes"
assert_not_contains "first deployment never runs compose down" "$(cat "$CLAW_STUB_LOG")" "compose down"
assert_not_contains "first deployment never removes volumes" "$(cat "$CLAW_STUB_LOG")" "volume rm"
assert_not_contains "first deployment never passes --remove-orphans" "$(cat "$CLAW_STUB_LOG")" "--remove-orphans"
assert_contains "first deployment recreates with --no-deps" "$(cat "$CLAW_STUB_LOG")" "up -d --no-deps --no-build"
assert_equals "a first deployment never brings up a database-file container" \
  "$(grep -c ' up -d .* clamav$' "$CLAW_STUB_LOG" || true)" "0"
# Profiled services whose profile is OFF (the default .env: no local-AI, no
# CLAW_SCRAPER_PROFILES) must not be built, created, recreated or waited on.
# The 2026-09-25 incident: only `local-ai` counted as a profile, so the first
# deploy after the scraper sidecars shipped started all seven of them on prod.
for sidecar in crawl4ai flaresolverr firecrawl-api firecrawl-playwright firecrawl-postgres firecrawl-redis firecrawl-rabbitmq; do
  assert_not_contains "a profile-off sidecar ($sidecar) never reaches docker" "$(cat "$CLAW_STUB_LOG")" " $sidecar"
  assert_not_contains "a profile-off sidecar ($sidecar) is not in the plan" "$out" "- $sidecar"
done
assert_not_contains "a profile-off local-AI service never reaches docker" "$(cat "$CLAW_STUB_LOG")" " ollama-service"
assert_not_contains "no scraper profile is exported when none is configured" "$(cat "$CLAW_STUB_LOG")" "profiles=crawl4ai"

# ─── Selective deployment ────────────────────────────────────────────────────
reset_docker_log
out="$(deploy "$SHA_PAYMENT")"
assert_contains "selective deployment succeeds" "$out" "Deployment successful"
assert_contains "selective deployment names payment-service" "$out" "- payment-service"
assert_not_contains "selective deployment leaves the frontend alone" "$out" "- frontend"
build_line="$(grep -m1 ' build ' "$CLAW_STUB_LOG" | sed 's/ build --pull / build /' || true)"
assert_equals "only payment-service is built" "${build_line##* build }" "payment-service"
assert_equals "selective deployment records the SHA" "$(deployed_sha)" "$SHA_PAYMENT"

# ─── Shared-package fan-out ──────────────────────────────────────────────────
reset_docker_log
out="$(deploy "$SHA_SHARED")"
assert_contains "shared-package deployment succeeds" "$out" "Deployment successful"
build_log="$(grep ' build ' "$CLAW_STUB_LOG" | sed 's/ build --pull / build /' || true)"
for consumer in payment-service workspace-service agent-service research-service chat-service health-service; do
  assert_contains "shared-auth change rebuilds $consumer" "$build_log" "$consumer"
done
# frontend is the one buildable, non-profiled service with no @claw/shared-auth
# edge in the dependency graph (it is a Next.js app, not a Nest service), so it
# is the one a shared-auth change must not touch. chat-service moved to the
# rebuild list on 2026-09-20 (ADR-112, revocation guard). health-service moved
# to it on 2026-09-24: StatusPageController now guards with AuthGuard +
# SessionRevocationGuard from @claw/shared-auth (commit f7d59436c, ADR-115 B3),
# so "health-service authenticates nothing" stopped being true.
assert_not_contains "shared-auth change spares frontend" "$build_log" "frontend"

# ─── Image-only container ────────────────────────────────────────────────────
# log-shipper has no `build:`, so it never reached PLAN_SERVICES: a change to
# its config deployed nothing at all, silently, forever (fixed 2026-09-20).
reset_docker_log
out="$(deploy "$SHA_SHIPPER")"
assert_contains "a config-only change to an image-only container deploys" "$out" "Deployment successful"
assert_contains "the plan names it as image-only" "$out" "log-shipper (image only)"
up_line="$(grep -m1 ' up -d .*log-shipper' "$CLAW_STUB_LOG" || true)"
assert_contains "the container is recreated, not restarted" "$up_line" "--force-recreate"
assert_not_contains "an image-only container is never built" "$(cat "$CLAW_STUB_LOG")" " build log-shipper"
assert_equals "the deployment is recorded" "$(deployed_sha)" "$SHA_SHIPPER"

# ─── Broad-impact change must not drop an image-only service ────────────────
# $SVC_COMPOSE_REL is itself a BROAD_IMPACT_PATHS entry, so DECLARING a new
# image-only service (grafana, prometheus, log-shipper) always means editing
# it in the same commit as the service's own config directory. Before the
# 2026-09-24 fix, compute_plan's broad branch reset the selection and
# reselected only $buildable, silently dropping any image-only service that
# had matched via CONFIG_DIR_SERVICES earlier in the same pass — which is
# exactly why grafana never reached production despite shipping days earlier
# (ADR-115). Reproduced here with log-shipper: a commit that touches both
# infra/vector/ and the compose file itself.
printf 'broad plus shipper\n' >>"$SRC/infra/vector/vector.yaml"
printf '# rehearsal broad-impact touch\n' >>"$SRC/docker/docker-compose.prod.services.yml"
git -C "$SRC" add -A >/dev/null
git -C "$SRC" commit --quiet --no-verify -m 'broad-impact compose edit plus log-shipper config' >/dev/null
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_BROAD_SHIPPER="$(git -C "$SRC" rev-parse HEAD)"

reset_docker_log
out="$(deploy "$SHA_BROAD_SHIPPER")"
assert_contains "a broad-impact deployment succeeds" "$out" "Deployment successful"
assert_contains "a broad-impact change still names the image-only service" "$out" "log-shipper (image only)"
up_line="$(grep -m1 ' up -d .*log-shipper' "$CLAW_STUB_LOG" || true)"
assert_contains "a broad-impact change still recreates the image-only container" "$up_line" "--force-recreate"
assert_equals "the broad-impact deployment is recorded" "$(deployed_sha)" "$SHA_BROAD_SHIPPER"

# ─── A non-local-AI profile, switched on in the production .env ─────────────
# CLAW_SCRAPER_PROFILES in the prod .env (the same source scripts/claw.sh
# reads) turns on exactly the named sidecar: it is deployed, its profile is
# exported to compose, and every OTHER profiled sidecar stays out.
printf 'CLAW_SCRAPER_PROFILES=crawl4ai\n' >>"$PROD/.env"
printf '# rehearsal broad-impact touch 2\n' >>"$SRC/docker/docker-compose.prod.services.yml"
git -C "$SRC" add -A >/dev/null
git -C "$SRC" commit --quiet --no-verify -m 'broad-impact compose edit with crawl4ai profile on' >/dev/null
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_PROFILE_ON="$(git -C "$SRC" rev-parse HEAD)"

reset_docker_log
out="$(deploy "$SHA_PROFILE_ON")"
assert_contains "a deploy with a scraper profile on succeeds" "$out" "Deployment successful"
assert_contains "the profile-on sidecar is in the plan" "$out" "- crawl4ai (image only)"
up_line="$(grep -m1 ' up -d .*crawl4ai' "$CLAW_STUB_LOG" || true)"
assert_contains "the profile-on sidecar is created" "$up_line" "crawl4ai"
assert_contains "its profile is exported to compose" "$(cat "$CLAW_STUB_LOG")" "profiles=crawl4ai"
for sidecar in flaresolverr firecrawl-api firecrawl-playwright firecrawl-postgres; do
  assert_not_contains "a still-off sidecar ($sidecar) stays out of docker" "$(cat "$CLAW_STUB_LOG")" " $sidecar"
done
assert_equals "the profile-on deployment is recorded" "$(deployed_sha)" "$SHA_PROFILE_ON"
# Back to the default for every later scenario.
sed -i '/^CLAW_SCRAPER_PROFILES=/d' "$PROD/.env"

# ─── The Highlight upload scanner is healthy BEFORE the worker is recreated ──
# highlight-clamav (ADR-259) is an image-only service. Image-only services used to be created AFTER every
# application container, and `up --no-deps` never waits for a depends_on, so on the first release the worker
# started with no scanner (an upload would wait, retry and be refused, never accepted unscanned, but the user saw
# a stuck check) and a scanner that failed to start was only noticed at the very end. The deployer now brings it
# up and waits for it (bounded by CLAW_DEPLOY_HEALTH_TIMEOUT) first; a scanner that does not come up fails the
# deployment before any application container is touched.
up_line_number() {
  grep -n " up -d .*$1" "$CLAW_STUB_LOG" | head -1 | cut -d: -f1
}
up_line_count() {
  grep -c " up -d .*$1" "$CLAW_STUB_LOG" || true
}

# Only the scanner's configuration changed: it alone is recreated, once, and no application container moves.
SHA_SCANNER="$(commit_change infra/clamav/clamd.conf 'scanner config')"
reset_docker_log
out="$(deploy "$SHA_SCANNER")"
assert_contains "a scanner-config-only deployment succeeds" "$out" "Deployment successful"
assert_contains "the plan names the scanner as image-only" "$out" "highlight-clamav (image only)"
assert_equals "the scanner is recreated exactly once" "$(up_line_count highlight-clamav)" "1"
assert_contains "the scanner is force-recreated (a directory mount, never a restart)" "$(grep -m1 ' up -d .*highlight-clamav' "$CLAW_STUB_LOG")" "--force-recreate"
assert_equals "no application container moves for a scanner-only change" "$(grep -c ' up -d .*\(live-service\|highlight-worker\)' "$CLAW_STUB_LOG" || true)" "0"
assert_contains "the scanner is waited for until healthy" "$out" "highlight-clamav -> healthy"
assert_equals "the scanner-only deployment is recorded" "$(deployed_sha)" "$SHA_SCANNER"

# Only application code changed: the worker is recreated, so the scanner is first made sure of (created if it is
# missing, left alone if it runs: no recreate) and is healthy before the worker is touched.
SHA_LIVE="$(commit_change apps/claw-live-service/src/main.ts 'live-service code')"
reset_docker_log
out="$(deploy "$SHA_LIVE")"
assert_contains "a worker-only deployment succeeds" "$out" "Deployment successful"
assert_contains "the plan recreates the worker" "$out" "- highlight-worker"
scanner_line="$(up_line_number highlight-clamav)"
worker_line="$(up_line_number highlight-worker)"
assert_contains "the scanner is ensured although its own files did not change" "$(sed -n "${scanner_line:-0}p" "$CLAW_STUB_LOG")" "highlight-clamav"
assert_contains "an ensured scanner is never recreated" "$(sed -n "${scanner_line:-0}p" "$CLAW_STUB_LOG")" "--no-recreate"
assert_not_contains "an ensured scanner is never force-recreated" "$(sed -n "${scanner_line:-0}p" "$CLAW_STUB_LOG")" "--force-recreate"
if [ -n "$scanner_line" ] && [ -n "$worker_line" ] && [ "$scanner_line" -lt "$worker_line" ]; then
  ok "the scanner is brought up before the worker"
else
  bad "the scanner is brought up before the worker" "scanner line: ${scanner_line:-none}, worker line: ${worker_line:-none}"
fi
assert_contains "the scanner is waited for before the worker is recreated" "$out" "highlight-clamav -> healthy"
assert_equals "the worker-only deployment is recorded" "$(deployed_sha)" "$SHA_LIVE"

# A broad release (the first one that declares the scanner is this shape): the scanner is recreated ONCE, first.
printf 'scanner config, broad\n' >>"$SRC/infra/clamav/clamd.conf"
printf '# rehearsal broad-impact touch 3\n' >>"$SRC/docker/docker-compose.prod.services.yml"
git -C "$SRC" add -A >/dev/null
git -C "$SRC" commit --quiet --no-verify -m 'broad-impact compose edit plus scanner config' >/dev/null
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_BROAD_SCANNER="$(git -C "$SRC" rev-parse HEAD)"
reset_docker_log
out="$(deploy "$SHA_BROAD_SCANNER")"
assert_contains "a broad deployment that carries the scanner succeeds" "$out" "Deployment successful"
assert_equals "a broad deployment recreates the scanner exactly once" "$(up_line_count highlight-clamav)" "1"
assert_contains "a broad deployment force-recreates the scanner" "$(grep -m1 ' up -d .*highlight-clamav' "$CLAW_STUB_LOG")" "--force-recreate"
scanner_line="$(up_line_number highlight-clamav)"
worker_line="$(up_line_number highlight-worker)"
if [ -n "$scanner_line" ] && [ -n "$worker_line" ] && [ "$scanner_line" -lt "$worker_line" ]; then
  ok "a broad deployment brings the scanner up before the worker"
else
  bad "a broad deployment brings the scanner up before the worker" "scanner line: ${scanner_line:-none}, worker line: ${worker_line:-none}"
fi
assert_contains "a broad deployment still recreates the other image-only containers" "$(grep -m1 ' up -d .*log-shipper' "$CLAW_STUB_LOG")" "--force-recreate"
assert_not_contains "the other image-only containers are not given the scanner's line" "$(grep -m1 ' up -d .*log-shipper' "$CLAW_STUB_LOG")" "highlight-clamav"
assert_equals "the broad scanner deployment is recorded" "$(deployed_sha)" "$SHA_BROAD_SCANNER"

# A scanner that does not become healthy fails the deployment BEFORE any application container is recreated, and
# the recorded SHA stays where it was.
printf 'scanner config, broken\n' >>"$SRC/infra/clamav/clamd.conf"
printf '# rehearsal broad-impact touch 4\n' >>"$SRC/docker/docker-compose.prod.services.yml"
git -C "$SRC" add -A >/dev/null
git -C "$SRC" commit --quiet --no-verify -m 'broad-impact compose edit plus a scanner that will not start' >/dev/null
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_SCANNER_BROKEN="$(git -C "$SRC" rev-parse HEAD)"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-highlight-clamav deploy "$SHA_SCANNER_BROKEN")"
assert_contains "an unhealthy scanner is named" "$out" "highlight-clamav -> unhealthy"
assert_contains "an unhealthy scanner fails the deployment with a clear message" "$out" "the upload scanner (highlight-clamav) did not become healthy"
assert_contains "the failure says nothing was recreated" "$out" "No application container was recreated"
assert_contains "the failure dumps the scanner's logs" "$out" "last 200 log lines: highlight-clamav"
assert_equals "no application container is recreated after a failed scanner" "$(grep -c ' up -d .*\(live-service\|highlight-worker\)' "$CLAW_STUB_LOG" || true)" "0"
assert_equals "an unhealthy scanner does not record the SHA" "$(deployed_sha)" "$SHA_BROAD_SCANNER"
assert_contains "an unhealthy scanner records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'

# ─── file-service is healthy ALONE before its callers are recreated (ADR-262) ─
# live-service, plugin-service and workspace-service call file-service's scan route, and file-service refuses to boot
# in production with scanning off. They are single-replica services recreated together in ONE `compose up --no-deps`,
# which never waits for a depends_on: a file-service that failed to boot used to be noticed only at the final health
# wait, with the callers already recreated and answering 503 to every upload. The deployer now recreates file-service
# alone and waits for it first; a failure dies with no caller touched.
commit_two() {
  mkdir -p "$(dirname "$SRC/$1")" "$(dirname "$SRC/$2")"
  printf '%s\n' "$3" >>"$SRC/$1"
  printf '%s\n' "$3" >>"$SRC/$2"
  git -C "$SRC" add -A >/dev/null
  git -C "$SRC" commit --quiet --no-verify -m "$3" >/dev/null
  git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
  git -C "$SRC" rev-parse HEAD
}
first_line_after() {
  # first_line_after <pattern> <line number>: the first log line matching the pattern after that line.
  grep -n "$1" "$CLAW_STUB_LOG" | cut -d: -f1 | awk -v after="$2" '$1 > after { print; exit }'
}

printf '%s\n' "$SHA_SCANNER_BROKEN" >"$PROD/.deploy/deployed-sha"
SHA_FS_LIVE="$(commit_two apps/claw-file-service/src/main.ts apps/claw-live-service/src/main.ts 'file-service and live-service code')"
reset_docker_log
out="$(deploy "$SHA_FS_LIVE")"
assert_contains "a file-service plus live-service deployment succeeds" "$out" "Deployment successful"
assert_contains "the plan recreates file-service" "$out" "- file-service"
assert_equals "file-service is recreated exactly once" "$(up_line_count file-service)" "1"
fs_line="$(up_line_number file-service)"
live_line="$(up_line_number live-service)"
assert_equals "file-service is recreated ALONE (its own compose line)" "$(sed -n "${fs_line:-0}p" "$CLAW_STUB_LOG" | grep -c 'live-service\|plugin-service\|workspace-service\|highlight-worker' || true)" "0"
if [ -n "$fs_line" ] && [ -n "$live_line" ] && [ "$fs_line" -lt "$live_line" ]; then
  ok "file-service is recreated before live-service"
else
  bad "file-service is recreated before live-service" "file-service line: ${fs_line:-none}, live-service line: ${live_line:-none}"
fi
health_line="$(first_line_after 'inspect.*cid-file-service' "${fs_line:-0}")"
if [ -n "$health_line" ] && [ -n "$live_line" ] && [ "$health_line" -lt "$live_line" ]; then
  ok "file-service is inspected for health BEFORE live-service is recreated"
else
  bad "file-service is inspected for health BEFORE live-service is recreated" "health line: ${health_line:-none}, live-service line: ${live_line:-none}"
fi
assert_contains "the deployment says file-service goes first" "$out" "file-service first"
assert_contains "file-service is waited for until healthy" "$out" "file-service -> healthy"
assert_equals "the file-service deployment is recorded" "$(deployed_sha)" "$SHA_FS_LIVE"

# file-service does not turn healthy: the deployment dies before ANY caller is recreated, the SHA stays, status is failed.
SHA_FS_BROKEN="$(commit_two apps/claw-file-service/src/main.ts apps/claw-live-service/src/main.ts 'file-service that will not start')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-file-service deploy "$SHA_FS_BROKEN")"
assert_contains "an unhealthy file-service is named" "$out" "file-service -> unhealthy"
assert_contains "an unhealthy file-service fails the deployment with a clear message" "$out" "file-service did not become healthy"
assert_contains "the failure says no caller was recreated" "$out" "No caller was recreated"
assert_contains "the failure dumps file-service's logs" "$out" "last 200 log lines: file-service"
assert_equals "no caller is recreated after a failed file-service" "$(grep -c ' up -d .*\(live-service\|plugin-service\|workspace-service\|highlight-worker\)' "$CLAW_STUB_LOG" || true)" "0"
assert_equals "an unhealthy file-service does not record the SHA" "$(deployed_sha)" "$SHA_FS_LIVE"
assert_contains "an unhealthy file-service records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'
assert_contains "an unhealthy file-service keeps the bounded failure code" "$(cat "$PROD/.deploy/status.json")" '"failureCode":"DEPLOYMENT_FAILED"'

# ─── The conversion worker is healthy ALONE before file-service, its only caller ─
# Its first release also creates the network the two share, so this is the first container move of that release.
printf '%s\n' "$SHA_FS_BROKEN" >"$PROD/.deploy/deployed-sha"
SHA_CONVERT="$(commit_two apps/claw-convert-worker/src/main.ts apps/claw-file-service/src/main.ts 'conversion worker and file-service code')"
reset_docker_log
out="$(deploy "$SHA_CONVERT")"
assert_contains "a conversion worker plus file-service deployment succeeds" "$out" "Deployment successful"
assert_equals "the conversion worker is recreated exactly once" "$(up_line_count convert-worker)" "1"
assert_equals "file-service is recreated exactly once after the worker" "$(up_line_count file-service)" "1"
cw_line="$(up_line_number convert-worker)"
fs_line="$(up_line_number file-service)"
assert_equals "the conversion worker is recreated ALONE" "$(sed -n "${cw_line:-0}p" "$CLAW_STUB_LOG" | grep -c 'file-service' || true)" "0"
health_line="$(first_line_after 'inspect.*cid-convert-worker' "${cw_line:-0}")"
if [ -n "$health_line" ] && [ -n "$fs_line" ] && [ "$cw_line" -lt "$health_line" ] && [ "$health_line" -lt "$fs_line" ]; then
  ok "the conversion worker is recreated and inspected for health BEFORE file-service is recreated"
else
  bad "the conversion worker is recreated and inspected for health BEFORE file-service is recreated" "worker: ${cw_line:-none}, health: ${health_line:-none}, file-service: ${fs_line:-none}"
fi
assert_equals "the conversion worker deployment is recorded" "$(deployed_sha)" "$SHA_CONVERT"

# The worker does not turn healthy: file-service and everything else keep running as they were.
SHA_CONVERT_BROKEN="$(commit_two apps/claw-convert-worker/src/main.ts apps/claw-file-service/src/main.ts 'conversion worker that will not start')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-convert-worker deploy "$SHA_CONVERT_BROKEN")"
assert_contains "an unhealthy conversion worker is named" "$out" "convert-worker did not become healthy"
assert_contains "the failure says file-service was not recreated" "$out" "file-service was not recreated"
assert_contains "the failure dumps the worker's logs" "$out" "last 200 log lines: convert-worker"
assert_equals "no application container moves after a failed conversion worker" "$(grep -c ' up -d .*\(file-service\|live-service\|plugin-service\|workspace-service\)' "$CLAW_STUB_LOG" || true)" "0"
assert_equals "an unhealthy conversion worker does not record the SHA" "$(deployed_sha)" "$SHA_CONVERT"

# file-service alone changed: it is recreated and waited for; no caller moves.
printf '%s\n' "$SHA_CONVERT_BROKEN" >"$PROD/.deploy/deployed-sha"
SHA_FS_ONLY="$(commit_change apps/claw-file-service/src/main.ts 'file-service code only')"
reset_docker_log
out="$(deploy "$SHA_FS_ONLY")"
assert_contains "a file-service-only deployment succeeds" "$out" "Deployment successful"
assert_equals "file-service alone is recreated once" "$(up_line_count file-service)" "1"
assert_equals "the conversion worker is not touched when it is not in the plan" "$(up_line_count convert-worker)" "0"
assert_equals "no caller moves for a file-service-only change" "$(grep -c ' up -d .*\(live-service\|plugin-service\|workspace-service\|highlight-worker\)' "$CLAW_STUB_LOG" || true)" "0"
assert_equals "the file-service-only deployment is recorded" "$(deployed_sha)" "$SHA_FS_ONLY"

# file-service is NOT in the plan: nothing changes (no extra step, no file-service line).
SHA_LIVE_ONLY="$(commit_change apps/claw-live-service/src/main.ts 'live-service code, file-service untouched')"
reset_docker_log
out="$(deploy "$SHA_LIVE_ONLY")"
assert_contains "a live-service-only deployment succeeds" "$out" "Deployment successful"
assert_equals "file-service is not touched when it is not in the plan" "$(up_line_count file-service)" "0"
assert_not_contains "no file-service step when it is not in the plan" "$out" "file-service first"
assert_equals "the live-service-only deployment is recorded" "$(deployed_sha)" "$SHA_LIVE_ONLY"

# ─── Stale scanner signatures warn, never fail ───────────────────────────────
# Nothing alerts on a scanner whose signatures stopped updating (the status page and claw_service_up know only
# file-service's clamd), so a release that touches the worker or the scanner reads the age of daily.c* and warns.
assert_not_contains "fresh signatures print no warning" "$out" "signatures are older than 2 days"
SHA_LIVE_STALE="$(commit_change apps/claw-live-service/src/main.ts 'live-service code, stale signatures')"
reset_docker_log
out="$(CLAW_STUB_SIGS_STALE=1 deploy "$SHA_LIVE_STALE")"
assert_contains "stale signatures only warn: the deployment succeeds" "$out" "Deployment successful"
assert_contains "stale signatures print the warning" "$out" "WARNING: the upload scanner's signatures are older than 2 days"
assert_equals "stale signatures do not block recording the SHA" "$(deployed_sha)" "$SHA_LIVE_STALE"

# ─── No-op (docs only) ───────────────────────────────────────────────────────
# Deploy the docs commit on top of the payment commit by rewinding state.
printf '%s\n' "$SHA_PAYMENT" >"$PROD/.deploy/deployed-sha"
reset_docker_log
out="$(deploy "$SHA_DOCS")"
assert_contains "docs-only deployment is a no-op" "$out" "No service is affected"
assert_contains "docs-only deployment still succeeds" "$out" "Deployment successful"
assert_equals "docs-only deployment records the SHA" "$(deployed_sha)" "$SHA_DOCS"
assert_not_contains "docs-only deployment builds nothing" "$(cat "$CLAW_STUB_LOG")" " build "

# ─── Idempotent re-deploy of the same SHA ────────────────────────────────────
reset_docker_log
out="$(deploy "$SHA_DOCS")"
assert_contains "re-deploying the same SHA succeeds" "$out" "Deployment successful"
assert_not_contains "re-deploying the same SHA builds nothing" "$(cat "$CLAW_STUB_LOG")" " build "

# ─── Rollback guard ──────────────────────────────────────────────────────────
out="$(deploy "$SHA_BASE")"
assert_contains "refuses to roll production backwards" "$out" "roll production BACKWARDS"
assert_equals "refused rollback leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_DOCS"

reset_docker_log
out="$(CLAW_DEPLOY_ALLOW_ROLLBACK=1 deploy "$SHA_BASE")"
assert_contains "explicit rollback is allowed" "$out" "ROLLBACK:"
assert_contains "explicit rollback warns about migrations" "$out" "migrations are NOT reversed"
assert_equals "explicit rollback records the older SHA" "$(deployed_sha)" "$SHA_BASE"

# ─── Build failure leaves production untouched ───────────────────────────────
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
reset_docker_log
out="$(CLAW_STUB_BUILD_FAIL=1 deploy "$SHA_PAYMENT")"
assert_contains "a failed build fails the deployment" "$out" "docker compose build failed"
assert_contains "a failed build says production is untouched" "$out" "production is still serving"
assert_not_contains "a failed build never reaches compose up" "$(cat "$CLAW_STUB_LOG")" "up -d"
assert_equals "a failed build leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_BASE"
assert_contains "a failed build records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'
assert_contains "a failed build records a bounded failure code" "$(cat "$PROD/.deploy/status.json")" '"failureCode":"DEPLOYMENT_FAILED"'

# ─── Health failure leaves the recorded SHA alone ────────────────────────────
reset_docker_log
out="$(CLAW_STUB_HEALTH=unhealthy deploy "$SHA_PAYMENT")"
assert_contains "an unhealthy service fails the deployment" "$out" "health verification failed"
assert_contains "an unhealthy service is named" "$out" "payment-service -> unhealthy"
assert_contains "failure dumps container logs" "$out" "last 200 log lines"
assert_equals "an unhealthy deployment does not record the SHA" "$(deployed_sha)" "$SHA_BASE"

# ─── Wedged build is aborted instead of holding the lock forever ─────────────
# The 2026-08-20 outage: a BuildKit step stopped making progress, `docker
# compose build` never returned, and the deployment held the lock for two days.
reset_docker_log
out="$(CLAW_STUB_BUILD_HANG=1 CLAW_DEPLOY_BUILD_TIMEOUT=2 deploy "$SHA_PAYMENT")"
assert_contains "a wedged build is aborted on its own timeout" "$out" "exceeded the 2s deployment limit"
assert_contains "a wedged build refuses to retry" "$out" "refusing to retry"
assert_contains "a wedged build fails the deployment" "$out" "docker compose build failed"
assert_equals "a wedged build leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_BASE"
assert_contains "a wedged build records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'
assert_no_stray_sleep "a wedged build"
# ─── Stalled BuildKit step: abort early, retry once on a fresh session ───────
# 2026-10-14: `unpacking to docker.io/library/...` hung for an hour. Output stops
# but the process lives, so only a no-output watchdog can tell it from a slow build.
reset_docker_log
rm -f "$CLAW_STUB_LOG.stalls"
out="$(CLAW_STUB_BUILD_STALL=1 CLAW_DEPLOY_BUILD_STALL_SECONDS=2 CLAW_DEPLOY_BUILD_STALL_POLL=1 deploy "$SHA_PAYMENT")"
assert_contains "a stalled build names the last line" "$out" "BuildKit stalled at: #36 unpacking to docker.io/library/claw-stub:latest"
assert_contains "a stalled build is retried once" "$out" "once with a fresh session"
assert_equals "a stall then success deploys the commit" "$(deployed_sha)" "$SHA_PAYMENT"
assert_no_stray_sleep "a stalled build"
printf '%s' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
reset_docker_log
rm -f "$CLAW_STUB_LOG.stalls"
out="$(CLAW_STUB_BUILD_STALL=9 CLAW_DEPLOY_BUILD_STALL_SECONDS=2 CLAW_DEPLOY_BUILD_STALL_POLL=1 deploy "$SHA_PAYMENT")"
assert_contains "a second stall gives the distinct error" "$out" "stalled twice"
assert_contains "a stall says to check the host memory" "$out" "check the host memory report"
assert_equals "a double stall builds exactly twice" "$(cat "$CLAW_STUB_LOG.stalls")" "2"
assert_equals "a double stall leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_BASE"
assert_contains "a double stall records BUILD_STALLED" "$(cat "$PROD/.deploy/status.json")" "BUILD_STALLED"
assert_no_stray_sleep "a double stall"
rm -f "$CLAW_STUB_LOG.stalls"
out="$(CLAW_DEPLOY_BUILD_STALL_SECONDS=0 deploy "$SHA_PAYMENT")"
assert_contains "rejects a stall window below one second" "$out" "CLAW_DEPLOY_BUILD_STALL_SECONDS must be at least 1 second"
out="$(CLAW_DEPLOY_BUILD_STALL_SECONDS=soon deploy "$SHA_PAYMENT")"
assert_contains "rejects a non-numeric stall window" "$out" "CLAW_DEPLOY_BUILD_STALL_SECONDS must be a whole number"
out="$(CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS=0 deploy "$SHA_PAYMENT")"
assert_contains "rejects a zero frontend stall window" "$out" "CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS must be a whole number"

# ─── A full host and a stale database are reported before the build, never fatal ─
# 2026-12-21: claw-mongodb had never been recreated with its cache cap, swap filled and the frontend build stalled.
printf 'MemAvailable: 2048000 kB\nSwapTotal: 8388604 kB\nSwapFree: 1024 kB\n' >"$WORK/meminfo"
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
reset_docker_log
out="$(CLAW_STUB_DB_DRIFT=1 CLAW_DEPLOY_MEMINFO="$WORK/meminfo" deploy "$SHA_PAYMENT")"
assert_contains "a full host is warned about" "$out" "WARNING: less than 4096 MB of memory plus swap is free"
assert_contains "a stale database is named" "$out" "WARNING: mongodb still runs an older definition"
assert_contains "the stale database comes with its command" "$out" "up -d --no-deps mongodb"
assert_not_contains "clamav is never called stale" "$out" "WARNING: clamav still runs"
assert_equals "both warnings are advice, the release still deploys" "$(deployed_sha)" "$SHA_PAYMENT"
assert_not_contains "the warning never recreates the database" "$(grep ' up ' "$CLAW_STUB_LOG" || true)" "mongodb"

out="$(CLAW_DEPLOY_BUILD_TIMEOUT=0 deploy "$SHA_PAYMENT")"
assert_contains "rejects a build timeout below one second" "$out" "must be at least 1 second"
out="$(CLAW_DEPLOY_BUILD_TIMEOUT=soon deploy "$SHA_PAYMENT")"
assert_contains "rejects a non-numeric build timeout" "$out" "whole number of seconds"

# ─── Automatic-deploy switch ─────────────────────────────────────────────────
# auth-service writes automation.json when an admin pauses the automatic lane
# from the deployment page. Only an automatic rollout obeys it.
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
printf '{"schemaVersion":1,"enabled":false,"updatedAt":"2026-08-13T10:29:58Z"}\n' \
  >"$PROD/.deploy/automation.json"
reset_docker_log
out="$(CLAW_DEPLOY_TRIGGER=auto deploy "$SHA_PAYMENT")"
assert_contains "a paused lane skips an automatic rollout" "$out" "Automatic deployment is paused"
assert_equals "a paused lane leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_BASE"
assert_not_contains "a paused lane never builds" "$(cat "$CLAW_STUB_LOG")" " build "

reset_docker_log
out="$(CLAW_DEPLOY_TRIGGER=manual deploy "$SHA_PAYMENT")"
assert_contains "a paused lane never blocks a manual rollout" "$out" "Deployment successful"
assert_equals "a manual rollout past a pause records the SHA" "$(deployed_sha)" "$SHA_PAYMENT"

out="$(CLAW_DEPLOY_TRIGGER=sideways deploy "$SHA_PAYMENT")"
assert_contains "an unknown trigger lane is rejected" "$out" "CLAW_DEPLOY_TRIGGER must be"

printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
printf '{"schemaVersion":1,"enabled":tru' >"$PROD/.deploy/automation.json"
reset_docker_log
out="$(CLAW_DEPLOY_TRIGGER=auto deploy "$SHA_PAYMENT")"
assert_contains "a truncated switch file leaves the lane on" "$out" "Deployment successful"
rm -f "$PROD/.deploy/automation.json"

printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
reset_docker_log
out="$(CLAW_DEPLOY_TRIGGER=auto deploy "$SHA_PAYMENT")"
assert_contains "no switch file means the lane is on" "$out" "Deployment successful"

# ─── A release commit that only re-versions manifests (ADR-123) ─────────────
# Every `chore(release)` commit rewrites "version" in ~25 manifests. The root
# package.json was broad impact, so each release rebuilt every image: 15 full
# rebuilds on 2026-09-24, clamd OOM-killed, production unreachable. Only the
# frontend, which inlines its own package.json version, may rebuild now.
if command -v python3 >/dev/null 2>&1 && python3 -c 'import json' >/dev/null 2>&1; then
  write_manifests() {
    local v="$1" pad="${2:-1.0.0}"
    printf '{\n  "name": "claw-e2e",\n  "version": "%s"\n}\n' "$v" >"$SRC/package.json"
    printf '{\n  "name": "@claw/shared-auth",\n  "version": "%s",\n  "dependencies": { "@claw/shared-types": "%s" }\n}\n' "$v" "$v" \
      >"$SRC/packages/shared-auth/package.json"
    printf '{\n  "name": "claw-payment-service",\n  "version": "%s"\n}\n' "$v" \
      >"$SRC/apps/claw-payment-service/package.json"
    printf '{\n  "name": "claw-frontend",\n  "version": "%s"\n}\n' "$v" >"$SRC/apps/claw-frontend/package.json"
    printf '{\n  "name": "claw-e2e",\n  "version": "%s",\n  "lockfileVersion": 3,\n  "packages": {\n    "": { "name": "claw-e2e", "version": "%s" },\n    "node_modules/left-pad": { "version": "%s" }\n  }\n}\n' \
      "$v" "$v" "$pad" >"$SRC/package-lock.json"
  }
  commit_all() {
    git -C "$SRC" add -A >/dev/null
    git -C "$SRC" commit --quiet --no-verify -m "$1" >/dev/null
    git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
    git -C "$SRC" rev-parse HEAD
  }

  write_manifests 9.8.7
  SHA_VERSIONED="$(commit_all 'versioned manifests')"
  # Recorded, not deployed: the scenario starts from a box already on it.
  printf '%s\n' "$SHA_VERSIONED" >"$PROD/.deploy/deployed-sha"

  write_manifests 9.8.8
  SHA_RELEASE="$(commit_all 'chore(release): Deployment Release v9.8.8')"
  reset_docker_log
  out="$(deploy "$SHA_RELEASE")"
  assert_contains "a release-only deployment succeeds" "$out" "Deployment successful"
  assert_contains "the version-only manifests are named" "$out" "Release-version-only manifest changes (no rebuild):"
  for manifest in package.json package-lock.json packages/shared-auth/package.json apps/claw-payment-service/package.json; do
    assert_contains "$manifest is recognised as version-only" "$out" "  $manifest"
  done
  assert_not_contains "a release-only commit is not broad impact" "$out" "broad-impact change"
  build_line="$(grep -m1 ' build ' "$CLAW_STUB_LOG" | sed 's/ build --pull / build /' || true)"
  assert_equals "a release-only commit rebuilds only the frontend (baked APP_VERSION)" "${build_line##* build }" "frontend"
  assert_contains "the deployment status carries the new version" "$(cat "$PROD/.deploy/status.json")" '"version":"9.8.8"'
  assert_equals "the release-only deployment is recorded" "$(deployed_sha)" "$SHA_RELEASE"

  # A real dependency change in the lockfile stays broad impact.
  write_manifests 9.8.8 1.0.1
  SHA_DEP="$(commit_all 'bump left-pad')"
  reset_docker_log
  out="$(deploy "$SHA_DEP")"
  assert_contains "a real lockfile change is broad impact" "$out" "broad-impact change: package-lock.json"
  build_log="$(grep ' build ' "$CLAW_STUB_LOG" | sed 's/ build --pull / build /' || true)"
  assert_contains "a real lockfile change rebuilds auth-service" "$build_log" "auth-service"
  assert_contains "a real lockfile change rebuilds payment-service" "$build_log" "payment-service"
else
  ok "release-version filter rehearsal (skipped — python3 unavailable)"
fi

# ─── Build cache is bounded on every outcome ─────────────────────────────────
# Until 2026-09-25 the prune ran only after a HEALTHY rollout; failed deploys
# never pruned and the cache reached 236 GB.
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"
reset_docker_log
out="$(CLAW_STUB_BUILD_FAIL=1 deploy "$SHA_PAYMENT")"
assert_contains "a failed build still fails" "$out" "docker compose build failed"
assert_equals "a failed build bounds the cache before AND after the build, to 10 GB" \
  "$(grep -c 'builder prune --all --force --keep-storage 10GB' "$CLAW_STUB_LOG")" "2"
assert_equals "a failed build removes dangling images once, on the way out" \
  "$(grep -c '^image prune -f$' "$CLAW_STUB_LOG")" "1"
assert_contains "a failed build still reports the disk" "$out" "Docker disk after clean-up:"
reset_docker_log
out="$(CLAW_STUB_HEALTH=unhealthy deploy "$SHA_PAYMENT")"
assert_contains "an unhealthy rollout still fails" "$out" "health verification failed"
assert_equals "an unhealthy rollout bounds the cache before the build and on exit" \
  "$(grep -c 'builder prune --all' "$CLAW_STUB_LOG")" "2"
assert_equals "an unhealthy rollout removes dangling images once, on the way out" \
  "$(grep -c '^image prune -f$' "$CLAW_STUB_LOG")" "1"
reset_docker_log
out="$(deploy "$SHA_PAYMENT")"
assert_equals "a healthy rollout bounds the cache before the build and once after health" \
  "$(grep -c 'builder prune --all' "$CLAW_STUB_LOG")" "2"
assert_equals "a healthy rollout removes dangling images once, after health" \
  "$(grep -c '^image prune -f$' "$CLAW_STUB_LOG")" "1"
assert_contains "a healthy rollout reports the disk" "$out" "Docker disk after clean-up:"
# Images go before the post-deployment cache bound (they pin cache records), and the
# first image prune comes after the last container was recreated.
image_prune_line="$(grep -n '^image prune -f$' "$CLAW_STUB_LOG" | head -1 | cut -d: -f1)"
last_up_line="$(grep -n ' up -d ' "$CLAW_STUB_LOG" | tail -1 | cut -d: -f1)"
last_cache_line="$(grep -n 'builder prune --all' "$CLAW_STUB_LOG" | tail -1 | cut -d: -f1)"
assert_equals "dangling images are removed after every container is recreated" \
  "$([ "${image_prune_line:-0}" -gt "${last_up_line:-99999}" ] && echo yes || echo no)" "yes"
assert_equals "dangling images are removed before the post-deployment cache bound" \
  "$([ "${image_prune_line:-99999}" -lt "${last_cache_line:-0}" ] && echo yes || echo no)" "yes"
# Only dangling images: never -a, system prune, volumes, networks, containers, or an image removal.
assert_equals "the clean-up never removes anything but dangling images and cache" \
  "$(grep -cE 'image prune -a|image prune --all|system prune|volume prune|network prune|container prune|^rmi |image rm' "$CLAW_STUB_LOG" || true)" "0"

# Restore the invariant the deploy-lock and orphan-guard blocks below assume:
# SHA_BASE recorded as deployed, so deploying SHA_PAYMENT is real work rather
# than an instant no-op that finishes before either guard can act.
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"

# ─── An abort during the clean-up leaves nothing behind ───
# The prune runs under `timeout`, in a process group of its own: ending only the deployer would leave it running.
mkdir -p "$WORK/cleanup-tmp"
reset_docker_log
(
  cd "$PROD" && TMPDIR="$WORK/cleanup-tmp" CLAW_STUB_PRUNE_HANG=1 exec bash scripts/deploy-prod.sh "$SHA_PAYMENT"
) >"$WORK/aborted-cleanup.out" 2>&1 &
aborted_pid=$!
waited=0
while [ "$waited" -lt 60 ] && ! grep -q '^image prune -f$' "$CLAW_STUB_LOG"; do
  sleep 1
  waited=$((waited + 1))
done
sleep 1
kill -TERM "$aborted_pid" 2>/dev/null || true
wait "$aborted_pid" 2>/dev/null || true
assert_contains "a deployment can be aborted during its clean-up" "$(cat "$WORK/aborted-cleanup.out")" "aborted by SIGTERM"
assert_no_stray_sleep "an aborted clean-up"
assert_equals "an aborted clean-up removes its temporary file" \
  "$(find "$WORK/cleanup-tmp" -name 'claw-docker-cleanup.*' | grep -c . || true)" "0"
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"

# ─── Deploy lock ─────────────────────────────────────────────────────────────
if command -v flock >/dev/null 2>&1; then
  (
    exec 201>"$PROD/.deploy/deploy.lock"
    flock 201
    CLAW_DEPLOY_LOCK_WAIT=0 deploy "$SHA_PAYMENT" >"$WORK/locked.out" 2>&1
  ) &
  wait $! >/dev/null 2>&1
  assert_contains "a held lock blocks a second deployment" "$(cat "$WORK/locked.out")" "another deployment holds"

  # Waiting must never be silent: silence on the SSH channel is what let a
  # firewall drop the connection while the deployer sat on a held lock.
  (
    exec 201>"$PROD/.deploy/deploy.lock"
    flock 201
    CLAW_DEPLOY_LOCK_WAIT=3 CLAW_DEPLOY_LOCK_HEARTBEAT=1 \
      deploy "$SHA_PAYMENT" >"$WORK/waiting.out" 2>&1
  ) &
  wait $! >/dev/null 2>&1
  assert_contains "waiting for the lock reports progress" "$(cat "$WORK/waiting.out")" "Waiting for the deploy lock: 1s of 3s"
  assert_contains "waiting for the lock names the holder" "$(cat "$WORK/waiting.out")" "holder: target="
else
  ok "deploy lock (skipped — flock unavailable)"
fi

# ─── Orphan guard ────────────────────────────────────────────────────────────
# A deployment whose SSH session dies must abort itself. Rehearsed with a
# throwaway session: setsid gives the deployment its own process group, and
# killing that group's leader is what losing sshd looks like from inside.
if command -v setsid >/dev/null 2>&1; then
  reset_docker_log
  : >"$WORK/orphan.out"
  # The owner stands in for sshd: it starts the deployment in a session of its
  # own and is then killed, exactly as a dropped connection kills sshd.
  bash -c "setsid bash -c \"cd '$PROD' && CLAW_DEPLOY_ORPHAN_GUARD=1 CLAW_DEPLOY_ORPHAN_GUARD_INTERVAL=1 \
    CLAW_STUB_BUILD_HANG=1 CLAW_DEPLOY_BUILD_TIMEOUT=120 \
    bash '$PROD/scripts/deploy-prod.sh' '$SHA_PAYMENT' >'$WORK/orphan.out' 2>&1\"; sleep 120" &
  orphan_owner=$!
  # Killing the owner is the point of the rehearsal, not a surprise worth a job
  # notice in the middle of the report.
  disown "$orphan_owner" 2>/dev/null || true
  sleep 6
  kill -9 "$orphan_owner" 2>/dev/null || true
  waited=0
  while [ "$waited" -lt 20 ] && ! grep -q 'session that started this deployment is gone' "$WORK/orphan.out"; do
    sleep 1
    waited=$((waited + 1))
  done
  assert_contains "an orphaned deployment reports why it stops" "$(cat "$WORK/orphan.out")" "session that started this deployment is gone"
  assert_contains "an orphaned deployment aborts on the signal" "$(cat "$WORK/orphan.out")" "aborted by SIGTERM"
  assert_contains "an orphaned deployment records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'
  # Nobody is reading its output any more, so the rollback writes to a log.
  assert_contains "an orphaned deployment says where its rollback is written" "$(cat "$WORK/orphan.out")" "rollback.log"
  assert_contains "an orphaned deployment still rolls back" "$(cat "$PROD/.deploy/rollback.log" 2>/dev/null)" "Rollback summary:"
  if command -v flock >/dev/null 2>&1; then
    if flock -w 5 "$PROD/.deploy/deploy.lock" -c true; then
      ok "an orphaned deployment releases the deploy lock"
    else
      bad "an orphaned deployment releases the deploy lock" "the lock is still held"
    fi
  fi
  assert_equals "an orphaned deployment leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_BASE"
else
  ok "orphan guard (skipped — setsid unavailable)"
fi

# The guard stays off unless the caller asks for it, so an operator's manual
# deployment is never killed by it.
reset_docker_log
out="$(deploy "$SHA_PAYMENT")"
assert_not_contains "the orphan guard is opt-in" "$out" "Orphan guard active"
printf '%s\n' "$SHA_BASE" >"$PROD/.deploy/deployed-sha"

# ─── file-service's clamav: the ONE databases-file container a release recreates (ADR-262) ─
# It lives in docker-compose.prod.databases.yml, which the deployer never applies, so the pinned image and
# infra/clamav-fileservice/clamd.conf had to be applied by hand. It is now recreated, alone, only when its own
# compose block or its config directory changed, and healthy before file-service is recreated.
commit_all_changes() {
  git -C "$SRC" add -A >/dev/null
  git -C "$SRC" commit --quiet --no-verify -m "$1" >/dev/null
  git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
  git -C "$SRC" rev-parse HEAD
}
# The recorded SHA becomes the commit the next one is built on, so each scenario diffs only its own change.
start_from_head() { git -C "$SRC" rev-parse HEAD >"$PROD/.deploy/deployed-sha"; }
DB_FILE="$SRC/docker/docker-compose.prod.databases.yml"
edit_database_block() {
  # edit_database_block <service> <sed command>: apply the sed command inside that service's block only.
  sed -i "/^  $1:\$/,/^  # ----/ { $2 ; }" "$DB_FILE"
}
all_up_count() { grep -c ' up -d ' "$CLAW_STUB_LOG" || true; }
clamav_up_count() { grep -c ' up -d .* clamav$' "$CLAW_STUB_LOG" || true; }

# Only clamd.conf changed: no compose line moves, so a plain `up` would be a no-op; it must be force-recreated.
start_from_head
SHA_CLAMD_CONF="$(commit_change infra/clamav-fileservice/clamd.conf '# rehearsal limit change')"
reset_docker_log
out="$(deploy "$SHA_CLAMD_CONF")"
assert_contains "a clamd.conf-only release succeeds" "$out" "Deployment successful"
assert_equals "a clamd.conf-only release recreates clamav once" "$(clamav_up_count)" "1"
assert_equals "a clamd.conf-only release brings up nothing else" "$(all_up_count)" "1"
clamav_line="$(grep -m1 ' up -d .* clamav$' "$CLAW_STUB_LOG" || true)"
assert_contains "clamav is brought up targeted and force-recreated" "$clamav_line" "up -d --no-deps --no-build --force-recreate clamav"
assert_contains "clamav is waited for until healthy" "$out" "clamav -> healthy"
assert_not_contains "a clamd.conf-only release builds nothing" "$(cat "$CLAW_STUB_LOG")" " build "
assert_equals "the clamd.conf-only release is recorded" "$(deployed_sha)" "$SHA_CLAMD_CONF"
assert_contains "the history names clamav" "$(tail -n 1 "$PROD/.deploy/history.log")" "$SHA_CLAMD_CONF clamav"

# The clamav compose block changed together with file-service code: clamav first, healthy, then file-service.
start_from_head
edit_database_block clamav 's/start_period: 120s/start_period: 150s/'
printf 'with a new scanner block\n' >>"$SRC/apps/claw-file-service/src/main.ts"
SHA_CLAMAV_BLOCK="$(commit_all_changes 'clamav compose block plus file-service code')"
reset_docker_log
out="$(deploy "$SHA_CLAMAV_BLOCK")"
assert_contains "a clamav-block release succeeds" "$out" "Deployment successful"
assert_contains "the plan names clamav" "$out" "- clamav (file-service scanner"
assert_equals "a clamav-block release recreates clamav once" "$(clamav_up_count)" "1"
clamav_line_number="$(grep -n ' up -d .* clamav$' "$CLAW_STUB_LOG" | head -1 | cut -d: -f1)"
fs_line="$(up_line_number file-service)"
health_line="$(first_line_after 'inspect.*cid-clamav' "${clamav_line_number:-0}")"
if [ -n "$health_line" ] && [ -n "$fs_line" ] && [ "$health_line" -lt "$fs_line" ]; then
  ok "clamav is inspected for health BEFORE file-service is recreated"
else
  bad "clamav is inspected for health BEFORE file-service is recreated" "health line: ${health_line:-none}, file-service line: ${fs_line:-none}"
fi
assert_equals "the clamav-block release is recorded" "$(deployed_sha)" "$SHA_CLAMAV_BLOCK"

# Another database's block changed, and only a comment inside clamav's: nothing of the databases file moves.
start_from_head
edit_database_block redis 's/retries: [0-9]*/retries: 9/'
sed -i '/^  clamav:$/a\    # a comment is not a change of the container' "$DB_FILE"
SHA_REDIS_BLOCK="$(commit_all_changes 'redis block and a clamav comment')"
reset_docker_log
out="$(deploy "$SHA_REDIS_BLOCK")"
assert_contains "a redis-block release succeeds" "$out" "Deployment successful"
assert_equals "a change to another database never brings anything up" "$(all_up_count)" "0"
assert_contains "the databases file is still reported for the operator" "$out" "docker/docker-compose.prod.databases.yml"
assert_equals "the redis-block release is recorded" "$(deployed_sha)" "$SHA_REDIS_BLOCK"

# A database AND clamav changed in one release: clamav alone.
start_from_head
edit_database_block redis 's/retries: 9/retries: 10/'
edit_database_block clamav 's/start_period: 150s/start_period: 160s/'
SHA_BOTH_BLOCKS="$(commit_all_changes 'redis and clamav blocks')"
reset_docker_log
out="$(deploy "$SHA_BOTH_BLOCKS")"
assert_equals "with a database changed beside it, only clamav is brought up" "$(all_up_count)" "1"
assert_equals "and that one line is clamav's" "$(clamav_up_count)" "1"
assert_equals "the two-block release is recorded" "$(deployed_sha)" "$SHA_BOTH_BLOCKS"

# The logging anchor clamav aliases changed: its container configuration changed, so it (alone) is recreated.
start_from_head
sed -i "s/max-file: '5'/max-file: '6'/" "$DB_FILE"
SHA_ANCHOR="$(commit_all_changes 'databases logging anchor')"
reset_docker_log
out="$(deploy "$SHA_ANCHOR")"
assert_equals "an anchor clamav uses recreates clamav" "$(clamav_up_count)" "1"
assert_equals "an anchor change brings up no database" "$(all_up_count)" "1"

# clamav does not turn healthy: the deployment dies there, nothing else is touched, the SHA stays.
start_from_head
SHA_BEFORE_BROKEN="$(deployed_sha | tr -d '[:space:]')"
printf '# a limit that stops clamd\n' >>"$SRC/infra/clamav-fileservice/clamd.conf"
printf 'with a scanner that will not start\n' >>"$SRC/apps/claw-file-service/src/main.ts"
printf 'with a scanner that will not start\n' >>"$SRC/apps/claw-live-service/src/main.ts"
SHA_CLAMAV_BROKEN="$(commit_all_changes 'a clamav that will not start')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_CLAMAV_BROKEN")"
assert_contains "an unhealthy clamav is named" "$out" "clamav -> unhealthy"
assert_contains "an unhealthy clamav fails with a clear message" "$out" "file-service's scanner (clamav) did not become healthy"
assert_contains "the failure says nothing else was recreated" "$out" "Nothing else was recreated"
assert_contains "the failure dumps clamav's logs" "$out" "last 200 log lines: clamav"
assert_equals "after an unhealthy clamav nothing else is brought up" "$(all_up_count)" "1"
assert_not_contains "after an unhealthy clamav nginx is left alone" "$(cat "$CLAW_STUB_LOG")" "nginx -s reload"
assert_equals "an unhealthy clamav does not record the SHA" "$(deployed_sha)" "$SHA_BEFORE_BROKEN"
assert_contains "an unhealthy clamav records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'

# `up` itself fails (a pull that cannot be done): same stop.
reset_docker_log
out="$(CLAW_STUB_UP_FAIL=1 deploy "$SHA_CLAMAV_BROKEN")"
assert_contains "a clamav that cannot be brought up fails clearly" "$out" "docker compose up failed for file-service's scanner (clamav)"
assert_equals "a failed clamav up is the only up" "$(all_up_count)" "1"
assert_equals "a failed clamav up does not record the SHA" "$(deployed_sha)" "$SHA_BEFORE_BROKEN"

# The SHA was not recorded, so the next deployment of the same commit tries again, then does the rest.
reset_docker_log
out="$(deploy "$SHA_CLAMAV_BROKEN")"
assert_contains "the retry succeeds" "$out" "Deployment successful"
assert_equals "the retry recreates clamav again" "$(clamav_up_count)" "1"
assert_equals "the retry records the SHA" "$(deployed_sha)" "$SHA_CLAMAV_BROKEN"

# A release that touches neither leaves clamav alone.
start_from_head
SHA_NO_CLAMAV="$(commit_change apps/claw-file-service/src/main.ts 'file-service code, scanner untouched')"
reset_docker_log
out="$(deploy "$SHA_NO_CLAMAV")"
assert_contains "a release without a scanner change succeeds" "$out" "Deployment successful"
assert_equals "clamav is not touched without a scanner change" "$(clamav_up_count)" "0"

# A failed scanner release leaves the BROKEN container running. A fix by revert shows no scanner difference against
# the recorded SHA, so the deployer remembers the unfinished apply and recreates clamav on the next deployment.
start_from_head
SHA_BAD_SCANNER="$(commit_change infra/clamav-fileservice/clamd.conf '# a bad limit, to be reverted')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_BAD_SCANNER")"
assert_contains "the bad scanner release fails" "$out" "did not become healthy"
git -C "$SRC" revert --no-edit HEAD >/dev/null
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_REVERTED="$(git -C "$SRC" rev-parse HEAD)"
reset_docker_log
out="$(deploy "$SHA_REVERTED")"
assert_contains "the revert release succeeds" "$out" "Deployment successful"
assert_equals "a revert after a failed scanner recreates clamav" "$(clamav_up_count)" "1"
assert_equals "the revert release is recorded" "$(deployed_sha)" "$SHA_REVERTED"
reset_docker_log
out="$(deploy "$SHA_REVERTED")"
assert_equals "once healthy, nothing is remembered" "$(clamav_up_count)" "0"

# The runbook's way back: deploying the recorded SHA after a failure puts that commit's scanner back.
SHA_BAD_AGAIN="$(commit_change infra/clamav-fileservice/clamd.conf '# another bad limit')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_BAD_AGAIN")"
assert_equals "the failed release keeps the recorded SHA" "$(deployed_sha)" "$SHA_REVERTED"
reset_docker_log
out="$(deploy "$SHA_REVERTED")"
assert_contains "redeploying the recorded SHA succeeds" "$out" "Deployment successful"
assert_equals "redeploying the recorded SHA recreates clamav" "$(clamav_up_count)" "1"
assert_equals "and brings up nothing else" "$(all_up_count)" "1"

# ─── A stuck scanner blocks every deployment, says so, and has an explicit way past it ───
MARKER="$PROD/.deploy/clamav-apply-pending"
marker_state() { if [ -f "$1" ]; then printf 'present'; else printf 'absent'; fi; }
payment_up_count() { up_line_count payment-service; }

start_from_head
SHA_STUCK="$(commit_change infra/clamav-fileservice/clamd.conf '# a limit that keeps clamd from starting')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_STUCK")"
assert_contains "the scanner failure names the marker file" "$out" "$MARKER"
assert_contains "it says the marker blocks later deployments" "$out" "blocks every later deployment"
assert_contains "it names the override" "$out" "CLAW_DEPLOY_SKIP_SCANNER=1"
reset_docker_log
out="$(CLAW_STUB_UP_FAIL=1 deploy "$SHA_STUCK")"
assert_contains "a failed up names the marker file too" "$out" "$MARKER"
assert_contains "and the override" "$out" "CLAW_DEPLOY_SKIP_SCANNER=1"

# An unrelated hotfix is blocked by the marker ...
SHA_HOTFIX="$(commit_change apps/claw-payment-service/src/main.ts 'hotfix while the scanner is broken')"
SHA_BEFORE_HOTFIX="$(deployed_sha)"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_HOTFIX")"
assert_contains "an unrelated hotfix is blocked by the stuck scanner" "$out" "did not become healthy"
assert_equals "the blocked hotfix recreates no application" "$(payment_up_count)" "0"
assert_equals "the blocked hotfix is not recorded" "$(deployed_sha)" "$SHA_BEFORE_HOTFIX"
# ... until the operator says so explicitly. Only the exact value 1 counts.
reset_docker_log
out="$(CLAW_DEPLOY_SKIP_SCANNER=yes CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_HOTFIX")"
assert_equals "any value but 1 does not skip the scanner" "$(clamav_up_count)" "1"
reset_docker_log
out="$(CLAW_DEPLOY_SKIP_SCANNER=1 CLAW_STUB_UNHEALTHY_CID=cid-clamav deploy "$SHA_HOTFIX")"
assert_contains "with the override the hotfix deploys" "$out" "Deployment successful"
assert_contains "the override is announced loudly" "$out" "WARNING: CLAW_DEPLOY_SKIP_SCANNER=1"
assert_equals "the override recreates no scanner" "$(clamav_up_count)" "0"
assert_equals "the hotfix service is recreated" "$(payment_up_count)" "1"
assert_contains "the hotfix service is still waited for" "$out" "payment-service -> healthy"
assert_equals "the override keeps the marker" "$(marker_state "$MARKER")" "present"
assert_equals "the hotfix is recorded" "$(deployed_sha)" "$SHA_HOTFIX"
assert_not_contains "the history does not claim the scanner" "$(tail -n 1 "$PROD/.deploy/history.log")" " clamav"

# The override never skips file-service's or an application's health.
SHA_FS_HOTFIX="$(commit_change apps/claw-file-service/src/main.ts 'file-service hotfix')"
reset_docker_log
out="$(CLAW_DEPLOY_SKIP_SCANNER=1 CLAW_STUB_UNHEALTHY_CID=cid-file-service deploy "$SHA_FS_HOTFIX")"
assert_contains "with the override an unhealthy file-service still fails" "$out" "file-service did not become healthy"
assert_equals "and is not recorded" "$(deployed_sha)" "$SHA_HOTFIX"
SHA_APP_BROKEN="$(commit_change apps/claw-payment-service/src/main.ts 'hotfix that does not start')"
reset_docker_log
out="$(CLAW_DEPLOY_SKIP_SCANNER=1 CLAW_STUB_UNHEALTHY_CID=cid-payment-service deploy "$SHA_APP_BROKEN")"
assert_contains "with the override an unhealthy application still fails" "$out" "health verification failed"
assert_equals "and is not recorded either" "$(deployed_sha)" "$SHA_HOTFIX"

# Without the override the next deployment applies the scanner and forgets the marker.
reset_docker_log
out="$(deploy "$SHA_APP_BROKEN")"
assert_equals "the next normal deployment recreates the scanner" "$(clamav_up_count)" "1"
assert_equals "and clears the marker" "$(marker_state "$MARKER")" "absent"

# A scanner change released WITH the override is remembered, not lost.
start_from_head
SHA_SKIPPED_CHANGE="$(commit_change infra/clamav-fileservice/clamd.conf '# released with the override')"
reset_docker_log
out="$(CLAW_DEPLOY_SKIP_SCANNER=1 deploy "$SHA_SKIPPED_CHANGE")"
assert_equals "a skipped scanner change brings nothing up" "$(all_up_count)" "0"
assert_equals "a skipped scanner change is remembered" "$(marker_state "$MARKER")" "present"
reset_docker_log
out="$(deploy "$SHA_SKIPPED_CHANGE")"
assert_equals "and applied by the next normal deployment" "$(clamav_up_count)" "1"
assert_equals "which clears the marker" "$(marker_state "$MARKER")" "absent"

# ─── The Highlight scanner remembers an unfinished recreate too ───
HL_MARKER="$PROD/.deploy/highlight-clamav-apply-pending"
start_from_head
SHA_HL_BAD="$(commit_change infra/clamav/clamd.conf 'a scanner config that does not start')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-highlight-clamav deploy "$SHA_HL_BAD")"
assert_contains "the Highlight scanner failure names its marker" "$out" "$HL_MARKER"
assert_contains "and the override" "$out" "CLAW_DEPLOY_SKIP_SCANNER=1"
git -C "$SRC" revert --no-edit HEAD >/dev/null
git -C "$SRC" push --quiet origin HEAD:refs/heads/main >/dev/null 2>&1
SHA_HL_REVERTED="$(git -C "$SRC" rev-parse HEAD)"
reset_docker_log
out="$(deploy "$SHA_HL_REVERTED")"
assert_contains "the revert release succeeds" "$out" "Deployment successful"
assert_contains "a revert force-recreates the Highlight scanner" "$(grep -m1 ' up -d .*highlight-clamav' "$CLAW_STUB_LOG")" "--force-recreate"
assert_equals "the Highlight marker is cleared once healthy" "$(marker_state "$HL_MARKER")" "absent"
reset_docker_log
out="$(deploy "$SHA_HL_REVERTED")"
assert_equals "nothing is remembered afterwards" "$(up_line_count highlight-clamav)" "0"

# The override gets a release past a stuck Highlight scanner, the worker included, and keeps the marker.
SHA_HL_BAD_AGAIN="$(commit_change infra/clamav/clamd.conf 'again a scanner config that does not start')"
reset_docker_log
out="$(CLAW_STUB_UNHEALTHY_CID=cid-highlight-clamav deploy "$SHA_HL_BAD_AGAIN")"
SHA_HL_WORKER="$(commit_change apps/claw-live-service/src/main.ts 'worker hotfix with a stuck scanner')"
reset_docker_log
out="$(CLAW_DEPLOY_SKIP_SCANNER=1 CLAW_STUB_UNHEALTHY_CID=cid-highlight-clamav deploy "$SHA_HL_WORKER")"
assert_contains "the override gets past a stuck Highlight scanner" "$out" "Deployment successful"
assert_equals "the Highlight scanner is not touched" "$(up_line_count highlight-clamav)" "0"
assert_contains "the worker is still recreated and waited for" "$out" "highlight-worker -> healthy"
assert_equals "the Highlight marker is kept" "$(marker_state "$HL_MARKER")" "present"
reset_docker_log
out="$(deploy "$SHA_HL_WORKER")"
assert_equals "redeploying without the override recreates it" "$(up_line_count highlight-clamav)" "1"
assert_equals "and clears its marker" "$(marker_state "$HL_MARKER")" "absent"

# ─── Release backups (owner order 2026-12-14) ───
# Every release is backed up BEFORE any container is recreated and again afterwards (owner order 2026-12-15), with or
# without a database migration, and does not go ahead without the first backup. One that rebuilds nothing counts too.
release_commit() {
  # release_commit <version> <file to change> <message>
  printf '{ "name": "claw-e2e", "version": "%s" }\n' "$1" >"$SRC/package.json"
  mkdir -p "$(dirname "$SRC/$2")"
  printf '%s\n' "$3" >>"$SRC/$2"
  commit_all_changes "$3"
}
backup_count() { grep -c "^backup --kind $1" "$CLAW_STUB_LOG" || true; }
line_of() { grep -n "$1" "$CLAW_STUB_LOG" | "${2:-head}" -n 1 | cut -d: -f1; }
MIGRATIONS="apps/claw-payment-service/prisma/migrations"

start_from_head
release_commit 10.0.0 apps/claw-payment-service/src/main.ts 'the old release' >/dev/null
start_from_head
SHA_NOT_INSTALLED="$(release_commit 10.1.0 "$MIGRATIONS/001_first/migration.sql" '-- first')"
reset_docker_log
out="$(deploy "$SHA_NOT_INSTALLED")"
assert_contains "without the backup tool a migration release still deploys" "$out" "Deployment successful"
assert_contains "and warns that no pre-release backup was taken" "$out" "NO pre-release backup is taken"
assert_contains "and that no post-release backup was taken" "$out" "NO post-release backup is taken"
assert_equals "without the backup tool nothing is run" "$(backup_count '')" "0"

mkdir -p "$CLAW_DEPLOY_BACKUP_CONF_DIR"

start_from_head
SHA_MIGRATION="$(release_commit 10.2.0 "$MIGRATIONS/002_second/migration.sql" '-- second')"
reset_docker_log
out="$(deploy "$SHA_MIGRATION")"
assert_contains "a migration release with backups succeeds" "$out" "Deployment successful"
assert_equals "it takes one pre-release backup, named after the OLD release" \
  "$(grep -c '^backup --kind pre-release --timeout 7200 --lock-wait 60 --release 10.1.0$' "$CLAW_STUB_LOG")" "1"
assert_equals "it takes one post-release backup, named after the NEW release" \
  "$(grep -c '^backup --kind post-release --timeout 7200 --lock-wait 60 --release 10.2.0$' "$CLAW_STUB_LOG")" "1"
pre_line="$(line_of '^backup --kind pre-release')"
post_line="$(line_of '^backup --kind post-release')"
first_up="$(line_of ' up -d ')"
last_up="$(line_of ' up -d ' tail)"
build_at="$(line_of ' build ' tail)"
prune_at="$(line_of '^image prune -f$')"
assert_equals "the pre-release backup runs after the build and before any container is recreated" \
  "$([ "${build_at:-99999}" -lt "${pre_line:-0}" ] && [ "${pre_line:-99999}" -lt "${first_up:-0}" ] && echo yes || echo no)" "yes"
assert_equals "the post-release backup runs after the rollout and before the disk clean-up" \
  "$([ "${last_up:-99999}" -lt "${post_line:-0}" ] && [ "${post_line:-99999}" -lt "${prune_at:-0}" ] && echo yes || echo no)" "yes"

start_from_head
SHA_PLAIN="$(release_commit 10.3.0 apps/claw-payment-service/src/main.ts 'no migration')"
reset_docker_log
out="$(deploy "$SHA_PLAIN")"
assert_contains "a release without a migration succeeds" "$out" "Deployment successful"
assert_equals "it takes one pre-release backup, named after the OLD release" \
  "$(grep -c '^backup --kind pre-release --timeout 7200 --lock-wait 60 --release 10.2.0$' "$CLAW_STUB_LOG")" "1"
assert_equals "and one post-release backup" "$(backup_count post-release)" "1"
pre_line="$(line_of '^backup --kind pre-release')"
first_up="$(line_of ' up -d ')"
assert_equals "without a migration too the backup comes before any container is recreated" \
  "$([ "${pre_line:-99999}" -lt "${first_up:-0}" ] && echo yes || echo no)" "yes"

# A backup disk below the tool's floor is exit 1 like any other failure of the tool.
start_from_head
SHA_NO_ROOM="$(release_commit 10.3.1 apps/claw-payment-service/src/main.ts 'no room for the backup state')"
reset_docker_log
out="$(CLAW_STUB_BACKUP_FAIL=pre-release deploy "$SHA_NO_ROOM")"
assert_contains "a failed pre-release backup aborts a release without a migration" "$out" "the pre-release backup failed (exit 1)"
assert_equals "nothing is recreated without that backup" "$(all_up_count)" "0"
assert_equals "the release without a backup is not recorded" "$(deployed_sha)" "$SHA_PLAIN"
reset_docker_log
out="$(deploy "$SHA_NO_ROOM")"
assert_contains "the same release deploys once the backup works" "$out" "Deployment successful"

start_from_head
SHA_BLOCKED="$(release_commit 10.4.0 "$MIGRATIONS/003_third/migration.sql" '-- third')"
reset_docker_log
out="$(CLAW_STUB_BACKUP_FAIL=pre-release CLAW_STUB_BACKUP_EXIT=124 deploy "$SHA_BLOCKED")"
assert_contains "a failed pre-release backup aborts a migration release" "$out" "the pre-release backup failed (exit 124)"
assert_contains "it names the override" "$out" "CLAW_DEPLOY_SKIP_BACKUP=1"
assert_equals "nothing is recreated after a failed pre-release backup" "$(all_up_count)" "0"
assert_equals "no post-release backup follows" "$(backup_count post-release)" "0"
assert_equals "the aborted release is not recorded" "$(deployed_sha)" "$SHA_NO_ROOM"
assert_contains "the aborted release records failed status" "$(cat "$PROD/.deploy/status.json")" '"state":"failed"'
assert_contains "the image tags are put back" "$out" "Rollback summary:"

reset_docker_log
out="$(CLAW_DEPLOY_SKIP_BACKUP=1 CLAW_STUB_BACKUP_FAIL=pre-release deploy "$SHA_BLOCKED")"
assert_contains "the override releases past a broken backup" "$out" "Deployment successful"
assert_contains "the override is announced" "$out" "WARNING: CLAW_DEPLOY_SKIP_BACKUP=1"
assert_equals "the override runs no backup" "$(backup_count '')" "0"

start_from_head
SHA_POST_FAILS="$(release_commit 10.5.0 apps/claw-payment-service/src/main.ts 'post backup fails')"
reset_docker_log
out="$(CLAW_STUB_BACKUP_FAIL=post-release CLAW_STUB_BACKUP_SLEEP=3 CLAW_DEPLOY_BACKUP_HEARTBEAT=1 deploy "$SHA_POST_FAILS")"
assert_contains "a failed post-release backup only warns" "$out" "WARNING: the post-release backup failed (exit 1)"
assert_contains "and flags it on the workflow run" "$out" "::warning title=Post-release backup failed::"
assert_contains "the deployment still succeeds" "$out" "Deployment successful"
assert_equals "and is recorded" "$(deployed_sha)" "$SHA_POST_FAILS"
assert_contains "a long backup keeps the connection talking" "$out" "The post-release backup is still running"
assert_contains "the clean-up still runs" "$out" "Docker disk after clean-up:"

start_from_head
SHA_DOCS_AGAIN="$(release_commit 10.5.0 docs/notes.md 'docs after backups')"
reset_docker_log
out="$(CLAW_STUB_BACKUP_FAIL=pre-release deploy "$SHA_DOCS_AGAIN")"
assert_contains "a release that rebuilds nothing does not go ahead without its backup either" "$out" "the pre-release backup failed (exit 1)"
assert_equals "and is not recorded" "$(deployed_sha)" "$SHA_POST_FAILS"
reset_docker_log
out="$(deploy "$SHA_DOCS_AGAIN")"
assert_contains "a release that rebuilds nothing succeeds" "$out" "Deployment successful"
assert_equals "it takes one pre-release backup" "$(backup_count pre-release)" "1"
assert_equals "and one post-release backup" "$(backup_count post-release)" "1"
reset_docker_log
out="$(deploy "$SHA_DOCS_AGAIN")"
assert_equals "deploying the live commit again takes no backup" "$(backup_count '')" "0"

out="$(CLAW_DEPLOY_BACKUP_TIMEOUT=soon deploy "$SHA_DOCS_AGAIN")"
assert_contains "rejects a non-numeric backup timeout" "$out" "CLAW_DEPLOY_BACKUP_TIMEOUT must be a whole number"

# A first deployment has no old release to name, and is backed up first all the same.
rm -f "$PROD/.deploy/deployed-sha"
reset_docker_log
out="$(deploy "$SHA_DOCS_AGAIN")"
assert_contains "a first deployment with the backup tool succeeds" "$out" "Deployment successful"
assert_equals "a first deployment takes one pre-release backup, of release 0.0.0" \
  "$(grep -c '^backup --kind pre-release --timeout 7200 --lock-wait 60 --release 0.0.0$' "$CLAW_STUB_LOG")" "1"
assert_equals "and one post-release backup" "$(backup_count post-release)" "1"
rm -rf "${CLAW_DEPLOY_BACKUP_CONF_DIR:?}"

# ─── No database is ever brought up, by any path of this rehearsal ───────────
# Every `up` of every scenario above, against every service of the real databases file except clamav.
database_services="$(awk '/^[^ #]/ { s = ($0 ~ /^services:/) } s && /^  [A-Za-z0-9_-]+:$/ { sub(/:$/, ""); sub(/^  /, ""); if ($0 != "clamav") print }' "$REPO_ROOT/docker/docker-compose.prod.databases.yml")"
database_count="$(printf '%s\n' "$database_services" | grep -c . || true)"
if [ "$database_count" -ge 18 ]; then
  ok "the databases file lists the database services to look for ($database_count)"
else
  bad "the databases file lists the database services to look for" "found only $database_count"
fi
named=""
for database in $database_services; do
  if grep -E " $database( |\$)" "$CLAW_STUB_LOG.all-ups" >/dev/null 2>&1; then
    named="$named $database"
  fi
done
assert_equals "no database service is ever named by an up" "$named" ""
assert_equals "every up names a service (a bare up would start the databases)" \
  "$(grep -cE '^up( -[^ ]+)*$' "$CLAW_STUB_LOG.all-ups" || true)" "0"
assert_equals "every up carries --no-deps" "$(grep -vc -- '--no-deps' "$CLAW_STUB_LOG.all-ups" || true)" "0"

# ─── Summary ─────────────────────────────────────────────────────────────────
printf '\n%s passed, %s failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]

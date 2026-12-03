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
        if [ "${CLAW_STUB_UP_FAIL:-0}" = "1" ]; then exit 1; fi
        exit 0
        ;;
      ps)
        shift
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
  "$SRC/infra/vector" "$SRC/infra/clamav" "$SRC/apps/claw-live-service/src" "$SRC/apps/claw-file-service/src"

cp "$REPO_ROOT/docker/docker-compose.prod.services.yml" "$SRC/docker/"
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

# file-service alone changed: it is recreated and waited for; no caller moves.
printf '%s\n' "$SHA_FS_BROKEN" >"$PROD/.deploy/deployed-sha"
SHA_FS_ONLY="$(commit_change apps/claw-file-service/src/main.ts 'file-service code only')"
reset_docker_log
out="$(deploy "$SHA_FS_ONLY")"
assert_contains "a file-service-only deployment succeeds" "$out" "Deployment successful"
assert_equals "file-service alone is recreated once" "$(up_line_count file-service)" "1"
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
assert_equals "a double stall builds exactly twice" "$(cat "$CLAW_STUB_LOG.stalls")" "2"
assert_equals "a double stall leaves the recorded SHA alone" "$(deployed_sha)" "$SHA_BASE"
assert_contains "a double stall records BUILD_STALLED" "$(cat "$PROD/.deploy/status.json")" "BUILD_STALLED"
assert_no_stray_sleep "a double stall"
rm -f "$CLAW_STUB_LOG.stalls"
out="$(CLAW_DEPLOY_BUILD_STALL_SECONDS=0 deploy "$SHA_PAYMENT")"
assert_contains "rejects a stall window below one second" "$out" "CLAW_DEPLOY_BUILD_STALL_SECONDS must be at least 1 second"
out="$(CLAW_DEPLOY_BUILD_STALL_SECONDS=soon deploy "$SHA_PAYMENT")"
assert_contains "rejects a non-numeric stall window" "$out" "CLAW_DEPLOY_BUILD_STALL_SECONDS must be a whole number"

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
assert_equals "a failed build prunes before AND after the build" \
  "$(grep -c 'builder prune --all --force --keep-storage 20GB' "$CLAW_STUB_LOG")" "2"
reset_docker_log
out="$(CLAW_STUB_HEALTH=unhealthy deploy "$SHA_PAYMENT")"
assert_contains "an unhealthy rollout still fails" "$out" "health verification failed"
assert_equals "an unhealthy rollout prunes before the build and on exit" \
  "$(grep -c 'builder prune' "$CLAW_STUB_LOG")" "2"
reset_docker_log
out="$(deploy "$SHA_PAYMENT")"
assert_equals "a healthy rollout prunes before the build and once after health" \
  "$(grep -c 'builder prune' "$CLAW_STUB_LOG")" "2"

# Restore the invariant the deploy-lock and orphan-guard blocks below assume:
# SHA_BASE recorded as deployed, so deploying SHA_PAYMENT is real work rather
# than an instant no-op that finishes before either guard can act.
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

# ─── Summary ─────────────────────────────────────────────────────────────────
printf '\n%s passed, %s failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]

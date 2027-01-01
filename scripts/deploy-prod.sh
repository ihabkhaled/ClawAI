#!/usr/bin/env bash
# =============================================================================
# ClawAI production deployment — exact-SHA, selective, non-destructive
# =============================================================================
# Deploys the EXACT commit CI tested, rebuilds only the Docker services that
# commit actually touches, recreates only those containers, waits for their
# healthchecks, and records the deployed SHA only after health passes.
#
# Usage:
#   ./scripts/deploy-prod.sh <target-commit-sha>
#   ./scripts/deploy-prod.sh --plan [--changed-files <file>] [--first-deployment]
#   ./scripts/deploy-prod.sh --help
#
# Environment:
#   CLAW_DEPLOY_ROOT            production checkout (default: this script's repo root)
#   CLAW_DEPLOY_LOCK_WAIT       seconds to wait for the deploy lock (default 1800)
#   CLAW_DEPLOY_HEALTH_TIMEOUT  seconds to wait per service healthcheck (default 420)
#   CLAW_DEPLOY_CRASH_LOOP_RESTARTS  container restarts before the rollout is
#                               failed as a crash loop instead of waiting out
#                               the health timeout (default 3)
#   CLAW_DEPLOY_BUILD_TIMEOUT   seconds the whole image build may take before it
#                               is aborted (default 10800: a broad release rebuilds
#                               every service one after another, and 3600 ran out
#                               on 2026-10-14). A wedged BuildKit step is caught
#                               earlier by the stall watchdog below.
#   CLAW_DEPLOY_BUILD_STALL_SECONDS  seconds a service build may print NOTHING before
#                               it is treated as a wedged BuildKit step (default
#                               600). The stalled build client is killed and that
#                               service is retried exactly once on a fresh
#                               BuildKit session; a second stall fails the deploy
#                               with BUILD_STALLED. The whole-build cap above stays.
#   CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS  the same window for the frontend only
#                               (default 1800): `next build` is silent while it compiles.
#   CLAW_DEPLOY_MIN_BUILD_MEMORY_MB  warn before a build when available memory plus
#                               free swap is below this (default 4096)
#   CLAW_DEPLOY_ORPHAN_GUARD    1 = abort as soon as the SSH session that started
#                               this deployment disappears. The CI workflow sets
#                               it; an operator running the script by hand, or
#                               under nohup, deliberately does not.
#   CLAW_DEPLOY_ORPHAN_GUARD_INTERVAL  seconds between orphan checks (default 30)
#   CLAW_DEPLOY_LOCK_HEARTBEAT  seconds between "still waiting for the lock"
#                               progress lines (default 15)
#   CLAW_DEPLOY_ALLOW_ROLLBACK  1 = permit deploying a commit older than the one
#                               currently deployed (emergency rollback). It
#                               never skips the price floor.
#   COMPOSE_PARALLEL_LIMIT      concurrent service image builds (default 1,
#                               accepted range 1-4)
#   CLAW_LOCAL_AI               true|false override for the local-AI profile;
#                               default reads the production .env, the same
#                               precedence rule scripts/claw.sh applies
#   CLAW_SCRAPER_PROFILES       comma list of scraper sidecar profiles to deploy
#                               (crawl4ai,flaresolverr,firecrawl); default reads
#                               the production .env, as scripts/claw.sh does.
#                               A profiled service whose profile is off is never
#                               built, created, recreated or waited on.
#   CLAW_DEPLOY_WORKFLOW_URL     optional https://github.com/... Actions run URL
#                               recorded as non-secret deployment metadata
#   CLAW_DEPLOY_TRIGGER         auto|manual — which lane started this rollout.
#                               'auto' (the default, used by the release
#                               workflow) obeys the automatic-deploy switch in
#                               .deploy/automation.json that an admin toggles
#                               from the deployment page; 'manual' always
#                               proceeds, so pausing the automatic lane can
#                               never lock an operator out of production.
#   CLAW_DEPLOY_SKIP_SCANNER    1 = emergency only: deploy WITHOUT any scanner
#                               step (clamav and highlight-clamav are not
#                               recreated, ensured or waited for), so a scanner
#                               that cannot turn healthy does not block a hotfix.
#                               The pending markers under .deploy/ are kept (and
#                               written for a skipped change), so the next normal
#                               deployment applies it. file-service and every
#                               application health check are unaffected.
#   CLAW_DEPLOY_SKIP_BACKUP     1 = emergency only: take NO release backup, so a
#                               broken backup tool cannot block a hotfix. Only the
#                               exact value 1 counts.
#   CLAW_DEPLOY_BACKUP_TIMEOUT  seconds one release backup may take, the wait for a
#                               running nightly backup included (default 7200)
#
# A deployment that fails after the build started ROLLS BACK: every image it
# rebuilt gets its :latest tag back on the image that was running, every
# container it replaced is recreated from that image with the previous commit's
# compose file, and the script still exits non-zero and says what it rolled back.
# All services of the release go back together, so production matches the
# recorded SHA. Not covered: a service with no previous image, image-only
# containers, nginx configuration, and database migrations, which are reported
# and never reversed. See "Rollback" below.
#
# What this script will NEVER do:
#   * `docker compose down`, `docker volume rm`, `docker system prune`
#   * `docker rm` on anything except ONE replica of the service being deployed,
#     during a rolling rollout or its rollback, with the id taken from
#     `compose ps -q <service>`.
#     Compose cannot replace a single replica of a scaled service outside swarm,
#     so a zero-downtime rollout cannot be expressed without it; sourcing the id
#     from the service's own containers is what keeps a database out of reach.
#   * pass `--remove-orphans` — the databases live in a SEPARATE compose file
#     under the same `claw` project, so compose would treat every database as an
#     orphan and delete it. Never add that flag here.
#   * stop or recreate a PostgreSQL, MongoDB, Redis or RabbitMQ container. The ONE container of the databases
#     compose file it does recreate is `clamav` (file-service's scanner; its only data is the signature volume),
#     alone, and only when the release changed that service's block or infra/clamav-fileservice
#     (ensure_clamav_current, ADR-262)
#   * `git clean`, `git reset --hard`, or anything else that removes the
#     untracked host state this box owns (.env, certs/, .deploy/,
#     infra/nginx/public-tls/*.conf)
#   * deploy, or roll back to, an image that cannot fence deep research price
#     rules (the price floor, see "Price floor" below). There is no override.
#   * reverse a Prisma migration — the prod entrypoint runs tools/prisma/migrate-service.mjs
#     forward only (scripts/docker-entrypoint.prod.sh). When the previous image
#     cannot read rows a migration wrote, it says so and names the SQL a person
#     runs (scripts/rollback, report_unreadable_rows)
#   * print .env or any secret
#
# Docker disk clean-up (owner order 2026-12-14: production keeps its disk at about
# 10-20% used, cleaned automatically, never by hand, never at the cost of an outage).
#   * Unused BuildKit cache is bounded to 10 GB before every image build (the
#     bound is a no-op while the cache is under it) and again after the
#     deployment. It evicts rebuildable cache only.
#   * After EVERY deployment that started a build, healthy, rolled back or
#     failed, the EXIT trap (or the end of a healthy run, once the SHA is
#     recorded) runs cleanup_docker_disk, in this order: dangling images
#     (`docker image prune -f`), then the cache bound, then one log line with
#     the disk use of Docker's root dir and a WARNING above 20%. Images go
#     first because images pin cache records: 265 dangling images (157 GB) kept
#     101 GB of cache "in use" although the bound asked for 20 GB.
#   * It runs only once the rollout result is known and any rollback has
#     finished. Docker itself keeps a dangling image that a container (running
#     or stopped) uses; the previous image of every rebuilt service is tagged
#     <name>:claw-rollback before the build, so it is never dangling. Tagged
#     images, containers, networks and volumes are never touched.
#   * One exception: an image pinned by digest (`name:tag@sha256:...`, clamav and
#     the firecrawl sidecars) has no local tag, so the prune may count it as
#     dangling (production is Docker 29.7.1 on the containerd `overlayfs` store).
#     While a container uses it, it is kept; an unused one may be removed and is
#     pulled again by digest the next time it is needed.
#   * Unused TAGGED images are deliberately NOT removed: backup scripts and the
#     security watchdog run images by `docker run` on demand, so an image no
#     container uses today may be needed tomorrow and the deployer cannot list
#     them. See docs/11-runbooks/runbook-production-disk-cleanup.md.
#   * Every step is best effort (a failure is a WARNING, never the deployment's
#     outcome), time-bounded, and says it is still working every 30 seconds.
# Until 2026-09-25 the cache prune ran only after a HEALTHY rollout, so a run of
# failed deploys grew the cache to 236 GB and filled the production disk. Until
# 2026-12-14 images were never removed at all.
#
# Release backups (owner order 2026-12-14), scripts/backup/claw-backup.sh, for every
# release: one that moves the deployed commit or recreates a container, rebuilds or
# not. Deploying the commit that is already live takes none.
#   * pre-release: every release, with or without a database migration (owner
#     order 2026-12-15). Taken after the build (if any) and before ANY container is
#     recreated or nginx reloaded, named after the OLD release (0.0.0 on a first deployment). If it
#     fails, the deployment is ABORTED with nothing recreated: a migration is never
#     reversed (see "Rollback") and new code writes data from its first second, so
#     a delayed release costs far less than releasing without a way back.
#   * post-release: after the healthy rollout is recorded and before the disk
#     clean-up, named after the NEW release. A failure only warns: the release is
#     already serving, and failing or rolling it back would not repair a backup.
#     It is flagged as a warning annotation on the GitHub run.
#   * A host without the tool (no /etc/claw-backup) gets a WARNING and deploys.
#     CLAW_DEPLOY_SKIP_BACKUP=1 is the emergency way past a broken tool.
# Runbook: docs/11-runbooks/runbook-backups.md
#
# A release commit re-versions every workspace manifest. A package.json or
# package-lock.json whose only differences are those release versions is not
# a change (ADR-123): python3 compares the two JSON documents with the version
# fields removed. Without python3 every changed manifest counts as real.
#
# Requires bash 4.4+ (empty-array expansion under `set -u`), git, docker,
# docker compose v2. flock is used when present; a POSIX mkdir lock is the
# fallback. python3 is optional (see above).
# =============================================================================

set -Eeuo pipefail

# ─── Self-copy re-exec ───────────────────────────────────────────────────────
# This script lives inside the very checkout it is about to move to another
# commit. bash reads a script lazily, by byte offset, so rewriting
# scripts/deploy-prod.sh mid-run makes the interpreter resume at a garbage
# offset in the new file. Running from a private copy makes the checkout
# harmless. A deploy therefore always executes the deployer that was on disk
# when it was invoked; the next deploy picks up the new one.
case "${1:-}" in
  --plan | --help | -h | '') ;;
  *)
    if [ "${CLAW_DEPLOY_REEXEC:-0}" != "1" ]; then
      _self_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
      _self="${_self_dir}/$(basename "${BASH_SOURCE[0]}")"
      _copy="$(mktemp "${TMPDIR:-/tmp}/claw-deploy-prod.XXXXXXXX")"
      cat "$_self" >"$_copy"
      chmod 700 "$_copy"
      export CLAW_DEPLOY_REEXEC=1
      export CLAW_DEPLOY_SELF="$_self"
      exec bash "$_copy" "$@"
    fi
    ;;
esac

# ─── Paths ───────────────────────────────────────────────────────────────────
ORIGIN_SELF="${CLAW_DEPLOY_SELF:-${BASH_SOURCE[0]}}"
DEFAULT_ROOT="$(cd "$(dirname "$ORIGIN_SELF")/.." && pwd)"
PROJECT_ROOT="${CLAW_DEPLOY_ROOT:-$DEFAULT_ROOT}"

ENV_FILE="$PROJECT_ROOT/.env"
STATE_DIR="$PROJECT_ROOT/.deploy"
STATE_FILE="$STATE_DIR/deployed-sha"
DEPLOYMENT_STATUS_FILE="$STATE_DIR/status.json"
AUTOMATION_FILE="$STATE_DIR/automation.json"
HISTORY_FILE="$STATE_DIR/history.log"
LOCK_FILE="$STATE_DIR/deploy.lock"
LOCK_DIR="$STATE_DIR/deploy.lock.d"

# The compose project every container, network and built image belongs to.
COMPOSE_PROJECT="claw"
SVC_COMPOSE_REL="docker/docker-compose.prod.services.yml"
DB_COMPOSE_REL="docker/docker-compose.prod.databases.yml"
DEP_GRAPH_REL=".ai/manifests/workspace-dependency-graph.json"

# Optional in production: exists only while CLAW_INCIDENT_SERVICE=true (compose profile `incident`).
INCIDENT_SERVICE="incident-service"

LOCK_WAIT_SECONDS="${CLAW_DEPLOY_LOCK_WAIT:-1800}"
HEALTH_TIMEOUT_SECONDS="${CLAW_DEPLOY_HEALTH_TIMEOUT:-420}"
# Restarts before a container is declared crash-looping instead of slow. Three,
# not one: a single restart can be a transient dependency race at boot, while
# three consecutive exits is a broken image. A fast crash reaches three within
# ~30s, so this is what keeps a doomed rollout from burning the full timeout.
CRASH_LOOP_RESTARTS="${CLAW_DEPLOY_CRASH_LOOP_RESTARTS:-3}"
BUILD_TIMEOUT_SECONDS="${CLAW_DEPLOY_BUILD_TIMEOUT:-10800}"
BUILD_STALL_SECONDS="${CLAW_DEPLOY_BUILD_STALL_SECONDS:-600}"
BUILD_STALL_POLL_SECONDS="${CLAW_DEPLOY_BUILD_STALL_POLL:-5}"
BUILD_STALL_STATUS=97
BUILD_STALLED=0
# `next build` prints nothing while it compiles (232-283 s on a healthy host), so the frontend gets a wider window.
FRONTEND_BUILD_STALL_SECONDS="${CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS:-1800}"
BUILD_STALL_WINDOW="$BUILD_STALL_SECONDS"
# Read before a build: a host with no free memory does not fail a build, it thrashes and prints nothing.
MEMINFO_FILE="${CLAW_DEPLOY_MEMINFO:-/proc/meminfo}"
MIN_BUILD_MEMORY_MB="${CLAW_DEPLOY_MIN_BUILD_MEMORY_MB:-4096}"
BUILD_PARALLEL_LIMIT="${COMPOSE_PARALLEL_LIMIT:-1}"
BUILD_RETRY_DELAYS=(10 30)

# A blocked deployer must keep talking. Total silence on the SSH channel is what
# lets a stateful firewall drop the connection, and a dropped connection used to
# leave the remote deploy running — holding the lock — with nobody watching.
LOCK_HEARTBEAT_SECONDS="${CLAW_DEPLOY_LOCK_HEARTBEAT:-15}"
ORPHAN_GUARD="${CLAW_DEPLOY_ORPHAN_GUARD:-0}"
ORPHAN_GUARD_INTERVAL="${CLAW_DEPLOY_ORPHAN_GUARD_INTERVAL:-30}"
ORPHAN_GUARD_PID=""

# Files that reach EVERY application image. Each service Dockerfile does
# `COPY package.json`, `COPY .npmrc` and `COPY packages/`, and the build context
# is the repo root filtered by .dockerignore — so a change to any of these can
# alter every image regardless of which workspace it sits next to.
# Deliberately NOT here: lint config (never runs inside an image) and
# docs/ rules/ tools/ .github/ .ai/ (never copied into an image).
# A container built from a published image reads its behaviour out of a
# bind-mounted config file, and nothing else in the tree associates that file
# with the container. This table is that association: `<directory>|<service>`,
# where the service must exist in the production compose file with no
# Dockerfile. Touching one of these directories recreates that container —
# recreate, never restart, because a bind-mounted file keeps its old inode
# across a restart (docs/11-runbooks/runbook-nginx-stale-config.md).
CONFIG_DIR_SERVICES=(
  'infra/vector|log-shipper'
  'infra/prometheus|prometheus'
  'infra/grafana|grafana'
  'infra/clamav|highlight-clamav'
  'infra/crawl4ai|crawl4ai'
)

BROAD_IMPACT_PATHS=(
  'package.json'
  'package-lock.json'
  '.npmrc'
  '.dockerignore'
  'scripts/docker-entrypoint.prod.sh'
  'docker/node-runtime.yml'
  "$SVC_COMPOSE_REL"
)

# Manifests whose "version" is compiled INTO an image, so a version-only change
# to them still changes that image. The frontend inlines
# apps/claw-frontend/package.json's version as APP_VERSION (the sidebar, the
# auth pages and the marketing footer show it), so skipping its rebuild would
# leave production displaying the previous release number. No backend reads
# its manifest version at runtime.
VERSION_BAKED_MANIFESTS=(
  'apps/claw-frontend/package.json'
)
# Changed manifests dropped from the plan because only release versions moved.
VERSION_ONLY_FILES=()

# Docker disk clean-up bookkeeping for the EXIT trap: a deployment that started an
# image build cleans up on the way out unless the success path already did.
BUILD_ATTEMPTED=0
DOCKER_CLEANUP_DONE=0
# Host-level numbers of this deployer: it runs before any service exists, so they
# are neither registry settings nor env vars (rule 76 covers application code).
# invariant(host-deployer): the owner's disk target is 10-20% used; the cache bound
# keeps the rebuildable part small enough for that on the 387 GB production disk.
BUILD_CACHE_BOUND="10GB"
BUILD_CACHE_PRUNE_TIMEOUT_SECONDS=900
IMAGE_PRUNE_TIMEOUT_SECONDS=900
DOCKER_DISK_WARN_PERCENT=20
DOCKER_INFO_TIMEOUT_SECONDS=30
CLEANUP_HEARTBEAT_SECONDS=30

# Release backups (backup_before_release, backup_after_release). The directory is
# the one infra/backup/install-backup.sh creates: without it the tool is not
# installed. Only the rehearsal points it elsewhere.
BACKUP_CONF_DIR="${CLAW_DEPLOY_BACKUP_CONF_DIR:-/etc/claw-backup}"
BACKUP_SCRIPT_REL="scripts/backup/claw-backup.sh"
BACKUP_TIMEOUT_SECONDS="${CLAW_DEPLOY_BACKUP_TIMEOUT:-7200}"
# invariant(host-deployer): how long a release backup waits for a running nightly one before giving up.
BACKUP_LOCK_WAIT_MINUTES=60
BACKUP_HEARTBEAT_SECONDS="${CLAW_DEPLOY_BACKUP_HEARTBEAT:-30}"
# invariant(host-deployer): time the tool gets past its own --timeout to clean up before the deployer kills it.
BACKUP_KILL_GRACE_SECONDS=60
SKIP_BACKUP="${CLAW_DEPLOY_SKIP_BACKUP:-0}"
# What runs in the background right now, so an aborted deployment leaves nothing
# behind (kill_running_children). `timeout` puts its command in a process group of
# its own, which the orphan guard's group signal does not reach.
BACKUP_PID=""
CLEANUP_PID=""
CLEANUP_OUT=""

# Rollback state (snapshot_rollback_images, perform_rollback). Armed from just
# before the first build until every service has been verified healthy.
ROLLBACK_ARMED=0
ROLLBACK_TAG="claw-rollback"

# ─── Price floor ─────────────────────────────────────────────────────────────
# An image from before the deep research fences takes any waiting job, whatever
# price rule started it, and prices it the old way. So once this release is the
# recorded one, the services below only ever run images that declare the
# rules they implement (a LABEL in their Dockerfile), automatic and manual
# rollback alike. CLAW_DEPLOY_ALLOW_ROLLBACK does not skip any of it.
# invariant(protocol): the commit that added the fences; an older one has none.
PRICE_FLOOR_COMMIT="2f6bcba3b394c147bc2157a867c4fbf9a8344712"
PRICE_FLOOR_LABEL="claw.deep-research.price-rules"
# invariant(protocol): every service that claims, writes or settles a deep research job, and every service that
# shares an image with one (research-browser): a shared image has one rollback choice.
PRICE_FLOOR_SERVICES="auth-service research-service research-worker research-browser chat-service"
PRICE_FLOOR_STRICT=1
PRICE_FLOOR_NEWER_RULE=0
# The previous commit's compose file, written next to the real one so its
# relative paths resolve the same way. Untracked, removed after the rollback.
ROLLBACK_COMPOSE_REL="docker/.claw-rollback-compose.yml"
# Where a rollback writes once the session that was reading it is gone.
ROLLBACK_LOG="$STATE_DIR/rollback.log"
declare -A ROLLBACK_IMAGE=()      # service -> image id to go back to, empty = none
declare -A ROLLBACK_CONTAINERS=() # service -> its container ids before the deployment

TMP_DIR=""
LOCK_DIR_HELD=0
SELF_COPY=""
if [ "${CLAW_DEPLOY_REEXEC:-0}" = "1" ]; then
  SELF_COPY="${BASH_SOURCE[0]}"
fi

# Compose profiles live on this host (resolve_active_profiles).
ACTIVE_PROFILES=""

# Plan outputs, populated by compute_plan.
PLAN_SERVICES=()
# The planned services whose image is actually BUILT: PLAN_SERVICES minus every
# service that names the same image as an earlier one (plan_image_builds).
# live-service and highlight-worker are ONE image run as two containers; it is
# built once and both are recreated from it.
PLAN_BUILD_SERVICES=()
# One `image: service service ...` line per image shared by planned services.
PLAN_SHARED_IMAGES=()
# Image-only containers this deployment must (re)create. They have no `build:`,
# so they never appear in PLAN_SERVICES, and before 2026-09-20 nothing could
# deploy them at all: a change to their config was silently a no-op forever.
PLAN_IMAGE_SERVICES=()
PLAN_INFRA_MANUAL=()
PLAN_NGINX_RELOAD=0
PLAN_REASON=""
PLAN_SELECTED='|'

# The Highlight Studio upload scanner (ADR-259) is an image-only service the worker's upload check cannot do without.
# ensure_highlight_scanner makes it healthy BEFORE any application container is recreated, so a release never starts
# the worker with no scanner and a scanner that will not start fails the deployment before anything moves.
HIGHLIGHT_SCANNER_SERVICE="highlight-clamav"
HIGHLIGHT_WORKER_SERVICE="highlight-worker"
# The same memory as CLAMAV_PENDING_FILE: written before the scanner is force-recreated, removed once it is healthy.
HIGHLIGHT_PENDING_FILE="$STATE_DIR/highlight-clamav-apply-pending"
# The operator's emergency way past a scanner that blocks every deployment. Only the exact value 1 counts.
SKIP_SCANNER="${CLAW_DEPLOY_SKIP_SCANNER:-0}"
# PLAN_IMAGE_SERVICES minus the scanner: the image-only containers recreated after the application containers.
OTHER_IMAGE_SERVICES=()

# file-service owns the scan route (POST /api/v1/internal/files/scan) that live-service, plugin-service and
# workspace-service call for every byte they accept, and it refuses to boot in production with scanning off (ADR-262).
# ensure_file_service_first recreates it ALONE and waits for it BEFORE those callers are recreated.
FILE_SERVICE="file-service"
FILE_SERVICE_RECREATED=0

# The file conversion worker, called by file-service only. ensure_convert_worker_first recreates it ALONE and waits for
# it BEFORE file-service, so a new file-service never meets a worker that is missing or of the previous release.
CONVERT_WORKER_SERVICE="convert-worker"
CONVERT_WORKER_RECREATED=0

# file-service's scanner (ADR-262). It is declared in the DATABASES compose file, which the deployer otherwise never
# applies, so its pinned image and infra/clamav-fileservice/clamd.conf used to reach production only by hand.
# ensure_clamav_current recreates it, and only it, when this release changed what it runs. A literal, never read from
# the environment, a changed file or a compose file: no input can make this path name a database.
CLAMAV_SERVICE="clamav"
CLAMAV_CONFIG_DIR="infra/clamav-fileservice"
# Present from just before a recreate until clamav is healthy. A failed release leaves the new, broken container
# running while the recorded SHA stays; a later diff can then show no scanner change (a fix by revert, or a redeploy of
# the recorded SHA), so this is what makes the next deployment recreate it anyway.
CLAMAV_PENDING_FILE="$STATE_DIR/clamav-apply-pending"
PLAN_CLAMAV=0

# Safe deployment-status projection. Raw errors and command output never enter
# this state; failureCode is deliberately bounded and machine-readable.
DEPLOYMENT_STATUS_ACTIVE=0
DEPLOYMENT_STATUS_STATE="running"
DEPLOYMENT_PHASE="preparing"
DEPLOYMENT_TARGET_SHA=""
DEPLOYMENT_PREVIOUS_SHA=""
DEPLOYMENT_VERSION=""
DEPLOYMENT_SERVICES=""
DEPLOYMENT_CURRENT_SERVICE=""
DEPLOYMENT_STARTED_AT=""
DEPLOYMENT_COMPLETED_AT=""
DEPLOYMENT_FAILURE_CODE="DEPLOYMENT_FAILED"
DEPLOYMENT_WORKFLOW_URL="${CLAW_DEPLOY_WORKFLOW_URL:-}"

cleanup() {
  local status=$?
  trap - EXIT
  stop_orphan_guard
  kill_running_children
  # First, before anything is recorded or notified: production is broken until
  # this has run, and the notification goes through auth-service, which may be
  # one of the broken services.
  if [ "$status" -ne 0 ] && [ "$ROLLBACK_ARMED" = "1" ]; then
    perform_rollback || true
  fi
  if [ "$status" -ne 0 ] && [ "$DEPLOYMENT_STATUS_ACTIVE" = "1" ]; then
    record_failed_deployment || true
  fi
  # Every outcome, not only a healthy one: a failed or aborted build leaves
  # just as much BuildKit cache and as many dangling images behind, and nothing
  # else ever evicts them. After the rollback above, never before it.
  if [ "$BUILD_ATTEMPTED" = "1" ] && [ "$DOCKER_CLEANUP_DONE" != "1" ]; then
    cleanup_docker_disk || true
  fi
  if [ "$LOCK_DIR_HELD" = "1" ]; then
    rm -f "$LOCK_DIR/pid" 2>/dev/null || true
    rmdir "$LOCK_DIR" 2>/dev/null || true
  fi
  if [ -n "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR" 2>/dev/null || true
  fi
  if [ -n "$SELF_COPY" ]; then
    rm -f "$SELF_COPY" 2>/dev/null || true
  fi
  exit "$status"
}
trap cleanup EXIT

# Without an explicit signal trap bash dies from SIGTERM without running the EXIT
# trap, so an aborted deployment would leave `.deploy/status.json` claiming it is
# still running. Trapping the signal turns it into an ordinary exit, which runs
# cleanup, records the failure, and releases the lock.
on_terminating_signal() {
  # The reader may be the session that just died: a write to it must not kill
  # the script before the EXIT trap has rolled back.
  trap '' PIPE
  err "" || true
  err "Deployment aborted by SIG$1." || true
  # Here too, not only in cleanup: a signal during the EXIT trap's own disk
  # clean-up exits without running that trap a second time.
  kill_running_children
  if [ "$ROLLBACK_ARMED" = "1" ] && [ "$ORPHAN_GUARD" = "1" ]; then
    err "Rolling back; the rest of this output goes to $ROLLBACK_LOG" || true
    exec >>"$ROLLBACK_LOG" 2>&1
  fi
  exit $((128 + $2))
}
trap 'on_terminating_signal TERM 15' TERM
trap 'on_terminating_signal INT 2' INT
trap 'on_terminating_signal HUP 1' HUP

# Stops a release backup or a docker prune still running, and removes the prune's
# output file.
kill_running_children() {
  local pid
  for pid in "$BACKUP_PID" "$CLEANUP_PID"; do
    if [ -n "$pid" ]; then
      kill_process_tree "$pid" || true
    fi
  done
  if [ -n "$CLEANUP_OUT" ]; then
    rm -f "$CLEANUP_OUT" || true
  fi
  BACKUP_PID=""
  CLEANUP_PID=""
  CLEANUP_OUT=""
}

log() { printf '%s\n' "$*"; }
err() { printf '%s\n' "$*" >&2; }
section() { printf '\n%s\n' "$*"; }

die() {
  err ""
  err "DEPLOYMENT FAILED: $*"
  err ""
  exit 1
}

# =============================================================================
# Orphan guard
# =============================================================================
# A CI deployment runs as a child of the sshd process that owns the connection.
# When that connection dies, sshd exits and everything left in the session is
# reparented to init — which is how a deployment from 2026-08-20 kept a wedged
# `docker compose build` alive for two days, holding the deploy lock and
# silently blocking every release after it. The guard watches for exactly that
# reparenting and terminates the whole process group, so a lost connection can
# never leave a deployment running unattended.
start_orphan_guard() {
  [ "$ORPHAN_GUARD" = "1" ] || return 0

  local pgid watched
  pgid="$(ps -o pgid= -p $$ 2>/dev/null | tr -d '[:space:]')"
  if [ -z "$pgid" ]; then
    err "Orphan guard disabled: ps does not report a process group on this host."
    return 0
  fi
  # The owner is the process that started the process group — under CI, the sshd
  # process that owns the connection. A group with nothing above it (nohup,
  # setsid) is watched through its own leader instead.
  watched="$(ps -o ppid= -p "$pgid" 2>/dev/null | tr -d '[:space:]')"
  if [ -z "$watched" ] || [ "$watched" = "1" ]; then
    watched="$pgid"
  fi

  (
    # The connection this guard watches is the one it would report through, so a
    # broken pipe must not kill the guard before it can stop the deployment.
    trap '' PIPE
    while sleep "$ORPHAN_GUARD_INTERVAL"; do
      if ! kill -0 "$watched" 2>/dev/null; then
        err "" || true
        err "The session that started this deployment is gone; aborting so the deploy lock is released." || true
        kill -TERM "-$pgid" 2>/dev/null || true
        exit 0
      fi
    done
  ) &
  ORPHAN_GUARD_PID=$!
  log "Orphan guard active: this deployment aborts if session $watched disappears."
}

stop_orphan_guard() {
  [ -n "$ORPHAN_GUARD_PID" ] || return 0
  kill "$ORPHAN_GUARD_PID" 2>/dev/null || true
  ORPHAN_GUARD_PID=""
}

json_string_or_null() {
  local value="${1:-}"
  if [ -z "$value" ]; then
    printf 'null'
    return 0
  fi
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//$'\n'/ }"
  value="${value//$'\r'/ }"
  printf '"%s"' "$value"
}

deployment_services_json() {
  local service first=1
  printf '['
  for service in $DEPLOYMENT_SERVICES; do
    if [ "$first" = "0" ]; then
      printf ','
    fi
    json_string_or_null "$service"
    first=0
  done
  printf ']'
}

write_deployment_status() {
  local updated_at services_json
  updated_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  services_json="$(deployment_services_json)"
  mkdir -p "$STATE_DIR"
  {
    printf '{'
    printf '"schemaVersion":1,'
    printf '"state":'; json_string_or_null "$DEPLOYMENT_STATUS_STATE"; printf ','
    printf '"phase":'; json_string_or_null "$DEPLOYMENT_PHASE"; printf ','
    printf '"targetSha":'; json_string_or_null "$DEPLOYMENT_TARGET_SHA"; printf ','
    printf '"previousSha":'; json_string_or_null "$DEPLOYMENT_PREVIOUS_SHA"; printf ','
    printf '"deployedSha":'; json_string_or_null "${DEPLOYMENT_DEPLOYED_SHA:-}"; printf ','
    printf '"version":'; json_string_or_null "$DEPLOYMENT_VERSION"; printf ','
    printf '"services":%s,' "$services_json"
    printf '"currentService":'; json_string_or_null "$DEPLOYMENT_CURRENT_SERVICE"; printf ','
    printf '"startedAt":'; json_string_or_null "$DEPLOYMENT_STARTED_AT"; printf ','
    printf '"updatedAt":'; json_string_or_null "$updated_at"; printf ','
    printf '"completedAt":'; json_string_or_null "$DEPLOYMENT_COMPLETED_AT"; printf ','
    printf '"workflowUrl":'; json_string_or_null "$DEPLOYMENT_WORKFLOW_URL"; printf ','
    printf '"failureCode":'; json_string_or_null "${DEPLOYMENT_STATUS_FAILURE_CODE:-}"
    printf '}\n'
  } >"$DEPLOYMENT_STATUS_FILE.tmp"
  mv -f "$DEPLOYMENT_STATUS_FILE.tmp" "$DEPLOYMENT_STATUS_FILE"
}

set_deployment_phase() {
  DEPLOYMENT_STATUS_STATE="running"
  DEPLOYMENT_PHASE="$1"
  DEPLOYMENT_CURRENT_SERVICE="${2:-}"
  write_deployment_status
}

notify_deployment_status() {
  local container_id
  container_id="$(docker ps --filter 'name=claw-auth-service' --filter 'status=running' --format '{{.ID}}' | head -n 1)" || true
  if [ -z "$container_id" ]; then
    err "Deployment notification skipped: auth-service is not running."
    return 0
  fi
  if docker exec "$container_id" node -e '
const https = require("node:https");
const request = https.request({ hostname: "localhost", port: 4001, path: "/api/v1/internal/deployment/notify", method: "POST", rejectUnauthorized: false, headers: { authorization: `Service ${process.env.INTER_SERVICE_AUTH_TOKEN ?? ""}` } }, (response) => {
  response.resume();
  response.on("end", () => process.exit(response.statusCode >= 200 && response.statusCode < 300 ? 0 : 1));
});
request.on("error", () => process.exit(1));
request.setTimeout(10000, () => request.destroy());
request.end();
' >/dev/null 2>&1; then
    log "Deployment notification request accepted."
  else
    err "Deployment notification could not be delivered; deployment status remains authoritative."
  fi
  return 0
}

record_failed_deployment() {
  DEPLOYMENT_STATUS_STATE="failed"
  DEPLOYMENT_COMPLETED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  DEPLOYMENT_STATUS_FAILURE_CODE="$DEPLOYMENT_FAILURE_CODE"
  write_deployment_status
  DEPLOYMENT_STATUS_ACTIVE=0
  notify_deployment_status
}

record_completed_deployment_status() {
  DEPLOYMENT_STATUS_STATE="completed"
  DEPLOYMENT_PHASE="completed"
  DEPLOYMENT_CURRENT_SERVICE=""
  DEPLOYMENT_DEPLOYED_SHA="$DEPLOYMENT_TARGET_SHA"
  DEPLOYMENT_COMPLETED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  DEPLOYMENT_STATUS_FAILURE_CODE=""
  write_deployment_status
  DEPLOYMENT_STATUS_ACTIVE=0
  notify_deployment_status
}

# SIGTERM then SIGKILL for a process and everything below it. The stalled build
# is `timeout -> docker compose -> buildx`; killing only the top leaves the
# BuildKit session client alive and the "fresh session" would not be fresh.
#
# The whole tree is collected in ONE `ps` snapshot BEFORE anything is signalled:
# killing leaves first lets their parents react (and exit, or spawn) while the
# walk is still running, and a child re-parented to init can no longer be found.
# Then one TERM to all, a short bounded wait, one KILL to the survivors.
kill_process_tree() {
  local root="$1" pid ppid tries
  local -a tree=("$root")
  local -a pids=() ppids=()
  local i changed=1

  while read -r pid ppid; do
    pids+=("$pid")
    ppids+=("$ppid")
  done < <(ps -eo pid=,ppid= 2>/dev/null)

  while [ "$changed" -eq 1 ]; do
    changed=0
    for i in "${!pids[@]}"; do
      case " ${tree[*]} " in
        *" ${pids[$i]} "*) continue ;;
      esac
      case " ${tree[*]} " in
        *" ${ppids[$i]} "*)
          tree+=("${pids[$i]}")
          changed=1
          ;;
      esac
    done
  done

  kill -TERM "${tree[@]}" 2>/dev/null || true
  for tries in 1 2 3 4 5 6 7 8 9 10; do
    for pid in "${tree[@]}"; do
      if kill -0 "$pid" 2>/dev/null; then
        sleep 0.2
        continue 2
      fi
    done
    return 0
  done
  kill -KILL "${tree[@]}" 2>/dev/null || true
}

# Says how much memory and swap are free, and warns when a build is likely to thrash. Never blocks a deployment.
report_host_memory() {
  local figures available swap_free swap_total
  [ -r "$MEMINFO_FILE" ] || return 0
  figures="$(awk '/^MemAvailable:/ { a = $2 } /^SwapTotal:/ { t = $2 } /^SwapFree:/ { f = $2 }
    END { if (a == "") exit 1; printf "%d %d %d", a / 1024, f / 1024, t / 1024 }' "$MEMINFO_FILE" 2>/dev/null)" ||
    return 0
  read -r available swap_free swap_total <<<"$figures"
  log "Host memory: ${available} MB available, ${swap_free} of ${swap_total} MB swap free."
  [ $((available + swap_free)) -lt "$MIN_BUILD_MEMORY_MB" ] || return 0
  err "WARNING: less than ${MIN_BUILD_MEMORY_MB} MB of memory plus swap is free. A build here can thrash and go silent."
  err "         Find the consumer: grep VmSwap /proc/[0-9]*/status | sort -k2 -rn | head"
}

# A deployment never recreates a database, so a changed definition (the mongod cache cap of 2026-12-15) stays
# unapplied until an operator applies it. Read-only: compares compose's hash with the running container's label.
warn_stale_databases() {
  local definitions service wanted cid running
  definitions="$(docker compose --env-file "$ENV_FILE" -p "$COMPOSE_PROJECT" -f "$PROJECT_ROOT/$DB_COMPOSE_REL" config --hash '*' 2>/dev/null 200>&-)" ||
    return 0
  while read -r service wanted; do
    # clamav is the one the deployment does recreate (ensure_clamav_current).
    [ -n "$wanted" ] && [ "$service" != "$CLAMAV_SERVICE" ] || continue
    cid="$(docker ps -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" --filter "label=com.docker.compose.service=$service" 2>/dev/null 200>&- | head -n 1)" ||
      continue
    [ -n "$cid" ] || continue
    running="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$cid" 2>/dev/null 200>&-)" ||
      continue
    [ "$running" != "$wanted" ] || continue
    err "WARNING: $service still runs an older definition than $DB_COMPOSE_REL; a deployment never recreates it."
    err "         In a quiet window: cd $PROJECT_ROOT && docker compose --env-file .env -p $COMPOSE_PROJECT -f $DB_COMPOSE_REL up -d --no-deps $service"
  done <<<"$definitions"
  return 0
}

# Runs one build of one service. Returns the build's status, or
# BUILD_STALL_STATUS when it printed nothing for BUILD_STALL_WINDOW seconds.
#
# Only the build CLIENT process tree is killed on a stall. The daemon, its cache
# and every other image are untouched: no `docker builder prune`, no
# `buildx stop`, no daemon restart. Dropping the client closes its BuildKit
# session, so the retry opens a new one over the same (warm) cache.
run_build_with_stall_watchdog() {
  local remaining="$1" service="$2" output_file="$3"
  local build_pid size last_size last_change last_line status

  BUILD_STALL_WINDOW="$BUILD_STALL_SECONDS"
  [ "$service" != "frontend" ] || BUILD_STALL_WINDOW="$FRONTEND_BUILD_STALL_SECONDS"
  : >"$output_file"
  (
    set +e
    compose_build_bounded "$remaining" "$service" 2>&1 | tee "$output_file"
    exit "${PIPESTATUS[0]}"
  ) &
  build_pid=$!
  last_size=0
  last_change="$SECONDS"
  last_poll="$SECONDS"

  while kill -0 "$build_pid" 2>/dev/null; do
    # Short slices so a build that finishes at once is noticed at once: a flat
    # BUILD_STALL_POLL_SECONDS sleep cost every service five idle seconds.
    sleep 0.2
    [ $((SECONDS - last_poll)) -ge "$BUILD_STALL_POLL_SECONDS" ] || continue
    last_poll="$SECONDS"
    size="$(wc -c <"$output_file" 2>/dev/null | tr -d ' ' || printf 0)"
    if [ "$size" != "$last_size" ]; then
      last_size="$size"
      last_change="$SECONDS"
      continue
    fi
    if [ $((SECONDS - last_change)) -ge "$BUILD_STALL_WINDOW" ] && kill -0 "$build_pid" 2>/dev/null; then
      last_line="$(tr '[\r]' '\n' <"$output_file" 2>/dev/null | grep -v '^[[:space:]]*$' | tail -n 1 || true)"
      BUILD_STALL_LAST_LINE="${last_line:-<no output>}"
      err "no build output for ${BUILD_STALL_WINDOW}s while building $service; aborting this build."
      kill_process_tree "$build_pid"
      wait "$build_pid" 2>/dev/null || true
      return "$BUILD_STALL_STATUS"
    fi
  done

  set +e
  wait "$build_pid"
  status=$?
  set -e
  return "$status"
}

build_services() {
  local service output_file attempt status delay elapsed remaining stall_retried
  local build_started_at="$SECONDS"

  # One build per IMAGE, not per container: a service that shares its image
  # with an earlier planned service is recreated from that build.
  for service in "${PLAN_BUILD_SERVICES[@]}"; do
    output_file="$TMP_DIR/build-output-$service"
    stall_retried=0
    attempt=0

    while true; do
      attempt=$((attempt + 1))
      elapsed=$((SECONDS - build_started_at))
      remaining=$((BUILD_TIMEOUT_SECONDS - elapsed))
      if [ "$remaining" -lt 1 ]; then
        err "production image builds exceeded ${BUILD_TIMEOUT_SECONDS}s; refusing to continue."
        return 124
      fi

      set +e
      run_build_with_stall_watchdog "$remaining" "$service" "$output_file"
      status=$?
      set -e

      if [ "$status" -eq 0 ]; then
        break
      fi

      # A stall is retried exactly once per service, on a fresh BuildKit
      # session. It does not consume a transient-network attempt.
      if [ "$status" -eq "$BUILD_STALL_STATUS" ]; then
        report_host_memory
        if [ "$stall_retried" -eq 0 ]; then
          stall_retried=1
          attempt=$((attempt - 1))
          err "BuildKit stalled at: ${BUILD_STALL_LAST_LINE}"
          err "retrying $service once with a fresh session."
          sleep 5
          continue
        fi
        BUILD_STALLED=1
        err "BuildKit stalled again at: ${BUILD_STALL_LAST_LINE}"
        err "build for $service stalled twice (no output for ${BUILD_STALL_WINDOW}s each); refusing to retry."
        return "$status"
      fi

      # 124 is the shared build deadline; 137 is its follow-up SIGKILL. Both
      # are deterministic and must not be retried.
      if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
        err "docker compose build for $service exceeded the ${BUILD_TIMEOUT_SECONDS}s deployment limit; refusing to retry."
        return "$status"
      fi

      if ! grep -Eqi 'ECONNRESET|ETIMEDOUT|EAI_AGAIN|network (is )?unreachable|temporary failure in name resolution|TLS handshake timeout|connection reset by peer' "$output_file"; then
        err "docker compose build failed for $service with a non-transient error; refusing to retry."
        return "$status"
      fi

      if [ "$attempt" -eq 3 ]; then
        err "docker compose build for $service exhausted 3 attempts after transient network failures."
        return "$status"
      fi

      delay="${BUILD_RETRY_DELAYS[$((attempt - 1))]}"
      err "docker compose build for $service hit a transient network failure; retrying in ${delay}s."
      sleep "$delay"
    done
  done
}

usage() {
  sed -n '2,47p' "$ORIGIN_SELF" | sed 's/^#\{1,\} \{0,1\}//'
}

# =============================================================================
# Service catalogue — derived from the production compose file, never hardcoded
# =============================================================================
# Emits one `service|dockerfile|profiles` record per compose service.
# `dockerfile` is empty for image-only services (nginx, the scraper sidecars);
# `profiles` is the comma-separated list of the service's compose profiles —
# empty when it has none (always deployed). Until 2026-09-25 this only noticed
# `local-ai` and every other profile read as "always on", which is how the
# first deploy after the scraper sidecars shipped started all seven on prod.
parse_compose_services() {
  awk '
    function add_profile(name) {
      gsub(/["'"'"'[:space:]]/, "", name)
      if (name == "") return
      profiles = (profiles == "") ? name : profiles "," name
    }
    /^[^[:space:]#]/ {
      in_services = ($0 ~ /^services:[[:space:]]*$/) ? 1 : 0
      next
    }
    in_services && /^  [A-Za-z0-9_.-]+:[[:space:]]*$/ {
      if (svc != "") print svc "|" dockerfile "|" profiles
      svc = $0
      sub(/^  /, "", svc)
      sub(/:[[:space:]]*$/, "", svc)
      dockerfile = ""
      profiles = ""
      in_profile_list = 0
      next
    }
    in_services && svc != "" && in_profile_list && /^[[:space:]]+-[[:space:]]*/ {
      line = $0
      sub(/^[[:space:]]+-[[:space:]]*/, "", line)
      add_profile(line)
      next
    }
    in_services && svc != "" && in_profile_list {
      in_profile_list = 0
    }
    in_services && svc != "" && /^[[:space:]]+dockerfile:[[:space:]]*/ {
      line = $0
      sub(/^[[:space:]]+dockerfile:[[:space:]]*/, "", line)
      gsub(/["'"'"']/, "", line)
      sub(/[[:space:]]+$/, "", line)
      dockerfile = line
      next
    }
    in_services && svc != "" && /^[[:space:]]+profiles:/ {
      line = $0
      sub(/^[[:space:]]+profiles:[[:space:]]*/, "", line)
      if (line == "") {
        in_profile_list = 1
        next
      }
      gsub(/[][]/, "", line)
      count = split(line, names, ",")
      for (i = 1; i <= count; i++) add_profile(names[i])
      next
    }
    END {
      if (svc != "") print svc "|" dockerfile "|" profiles
    }
  ' "$1"
}

# True when the compose file defines `service` under `services:` (image-only services included, which
# parse_compose_images leaves out).
compose_defines_service() {
  awk -v want="$2" '
    /^[^[:space:]#]/ { in_services = ($0 ~ /^services:[[:space:]]*$/) ? 1 : 0; next }
    in_services && /^  [A-Za-z0-9_.-]+:[[:space:]]*$/ { name = $0; sub(/^  /, "", name); sub(/:[[:space:]]*$/, "", name); if (name == want) found = 1 }
    END { exit found ? 0 : 1 }
  ' "$1"
}

# Emits one `service|image|dockerfile` record per compose service that BUILDS
# the image it NAMES (`build.dockerfile` plus a service-level `image:`).
# Services naming one image share it: plan_image_builds builds it once and
# every one of them is recreated from it. Image-only services (no Dockerfile)
# are not listed: they pull, they never build.
parse_compose_images() {
  awk '
    function flush() {
      if (svc != "" && image != "" && dockerfile != "") print svc "|" image "|" dockerfile
      svc = ""
    }
    /^[^[:space:]#]/ {
      flush()
      in_services = ($0 ~ /^services:[[:space:]]*$/) ? 1 : 0
      next
    }
    in_services && /^  [A-Za-z0-9_.-]+:[[:space:]]*$/ {
      flush()
      svc = $0
      sub(/^  /, "", svc)
      sub(/:[[:space:]]*$/, "", svc)
      image = ""
      dockerfile = ""
      next
    }
    in_services && svc != "" && /^    image:[[:space:]]*[^[:space:]]/ {
      line = $0
      sub(/^    image:[[:space:]]*/, "", line)
      sub(/[[:space:]]+#.*$/, "", line)
      gsub(/["'"'"']/, "", line)
      sub(/[[:space:]]+$/, "", line)
      image = line
      next
    }
    in_services && svc != "" && /^[[:space:]]+dockerfile:[[:space:]]*/ {
      line = $0
      sub(/^[[:space:]]+dockerfile:[[:space:]]*/, "", line)
      gsub(/["'"'"']/, "", line)
      sub(/[[:space:]]+$/, "", line)
      dockerfile = line
      next
    }
    END { flush() }
  ' "$1"
}

# What decides one service's container: its own block plus the top-level `x-` extension blocks (the YAML anchors it
# can alias), without comments and blank lines. Another service, a volume or a comment moving leaves it unchanged.
compose_service_definition() {
  awk -v want="  $2:" '
    /^[[:space:]]*(#.*)?$/ { next }
    /^[^[:space:]]/ {
      extension = ($0 ~ /^x-/) ? 1 : 0
      in_services = ($0 ~ /^services:[[:space:]]*$/) ? 1 : 0
      in_service = 0
    }
    extension { print; next }
    in_services && /^  [^[:space:]]/ { in_service = (index($0, want) == 1) ? 1 : 0 }
    in_service { print }
  ' "$1"
}

# =============================================================================
# Reverse dependency closure over the generated workspace dependency graph
# =============================================================================
# Edges are `{"from": "<consumer>", "to": "<dependency>"}`. Emits `from|to`.
parse_dep_edges() {
  awk '
    /"from"[[:space:]]*:/ {
      line = $0
      sub(/^.*"from"[[:space:]]*:[[:space:]]*"/, "", line)
      sub(/".*$/, "", line)
      from = line
      next
    }
    /"to"[[:space:]]*:/ && from != "" {
      line = $0
      sub(/^.*"to"[[:space:]]*:[[:space:]]*"/, "", line)
      sub(/".*$/, "", line)
      print from "|" line
      from = ""
    }
  ' "$1"
}

# Transitive closure: every workspace that consumes the given packages, directly
# or through another package. One level is not enough — a change to
# shared-constants reaches services that only import shared-utilities.
transitive_consumers() {
  local edges_file="$1"
  shift
  local set='|'
  local pkg from to
  for pkg in "$@"; do
    case "$set" in
      *"|$pkg|"*) ;;
      *) set="${set}${pkg}|" ;;
    esac
  done

  local round=0 changed=1
  while [ "$changed" = "1" ] && [ "$round" -lt 32 ]; do
    changed=0
    round=$((round + 1))
    while IFS='|' read -r from to; do
      [ -n "$from" ] || continue
      case "$set" in
        *"|$to|"*) ;;
        *) continue ;;
      esac
      case "$set" in
        *"|$from|"*) continue ;;
      esac
      set="${set}${from}|"
      changed=1
    done <"$edges_file"
  done

  printf '%s\n' "$set" | tr '|' '\n' | grep -v '^$' || true
}

# Every package under packages/ is published under the @claw scope. The
# package.json lookup exists so a future rename cannot silently mis-map; during
# a real deploy the working tree is still at the OLD commit, so a package added
# by the target commit falls through to the scope convention.
package_name_for_dir() {
  local dir="$1"
  local pkg_json="$PROJECT_ROOT/packages/$dir/package.json"
  local name=""
  if [ -f "$pkg_json" ]; then
    name="$(sed -n 's/^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$pkg_json" | head -1 || true)"
  fi
  printf '%s' "${name:-@claw/$dir}"
}

# Compose services that transitively consume the given packages. Returns
# non-zero when the dependency manifest is unusable — the caller escalates that
# to a full rebuild, because a missed consumer ships stale shared code.
dependency_consumers() {
  local edges="$TMP_DIR/dep-edges"
  parse_dep_edges "$DEP_GRAPH_SNAPSHOT" >"$edges" 2>/dev/null || true
  if [ ! -s "$edges" ]; then
    return 1
  fi

  local workspaces
  workspaces="$(transitive_consumers "$edges" "$@")"

  local ws svc dockerfile profiles dir out=''
  while IFS= read -r ws; do
    [ -n "$ws" ] || continue
    case "$ws" in
      @*) continue ;; # a package, not a deployable workspace
    esac
    while IFS='|' read -r svc dockerfile profiles; do
      [ -n "$dockerfile" ] || continue
      service_profiles_active "$profiles" || continue
      dir="${dockerfile%/*}"
      if [ "${dir##*/}" = "$ws" ]; then
        out="${out}${svc}"$'\n'
      fi
    done <"$CATALOGUE_FILE"
  done <<<"$workspaces"

  printf '%s' "$out"
}

# =============================================================================
# Deployment plan
# =============================================================================
select_service() {
  case "$PLAN_SELECTED" in
    *"|$1|"*) return 0 ;;
  esac
  PLAN_SELECTED="${PLAN_SELECTED}$1|"
}

# Inputs (globals): CHANGED_FILES_FILE, COMPOSE_SNAPSHOT, DEP_GRAPH_SNAPSHOT,
#                   FIRST_DEPLOYMENT, LOCAL_AI, TMP_DIR
# Outputs (globals): PLAN_SERVICES, PLAN_NGINX_RELOAD, PLAN_INFRA_MANUAL,
#                    PLAN_REASON
compute_plan() {
  PLAN_SERVICES=()
  PLAN_IMAGE_SERVICES=()
  PLAN_INFRA_MANUAL=()
  PLAN_NGINX_RELOAD=0
  PLAN_CLAMAV=0
  PLAN_REASON=""
  PLAN_SELECTED='|'

  CATALOGUE_FILE="$TMP_DIR/catalogue"
  parse_compose_services "$COMPOSE_SNAPSHOT" >"$CATALOGUE_FILE"
  [ -s "$CATALOGUE_FILE" ] || die "no services found in $SVC_COMPOSE_REL — refusing to guess"
  IMAGES_FILE="$TMP_DIR/images"
  parse_compose_images "$COMPOSE_SNAPSHOT" >"$IMAGES_FILE"

  local svc dockerfile profiles dir
  local nginx_present=0
  local dir_map="$TMP_DIR/dir-map"
  local buildable="$TMP_DIR/buildable"
  local image_only="$TMP_DIR/image-only"
  : >"$dir_map"
  : >"$buildable"
  : >"$image_only"

  while IFS='|' read -r svc dockerfile profiles; do
    [ -n "$svc" ] || continue
    if [ "$svc" = "nginx" ]; then
      nginx_present=1
    fi
    # A profiled service whose profile is off does not exist on this host, and
    # a deployment must never bring it into existence — build, create,
    # recreate or wait on it. This gate runs BEFORE the image-only branch:
    # the scraper sidecars are image-only, and when the gate sat after it they
    # were deployed whatever their profile said (incident 2026-09-25).
    if ! service_profiles_active "$profiles"; then
      continue
    fi
    if [ -z "$dockerfile" ]; then
      # nginx is recreated by reload_nginx on its own terms; every other
      # image-only container is deployable through CONFIG_DIR_SERVICES.
      [ "$svc" = "nginx" ] || printf '%s
' "$svc" >>"$image_only"
      continue
    fi
    printf '%s|%s\n' "${dockerfile%/*}" "$svc" >>"$dir_map"
    printf '%s\n' "$svc" >>"$buildable"
  done <"$CATALOGUE_FILE"

  if [ "$FIRST_DEPLOYMENT" = "1" ]; then
    PLAN_REASON="first automated deployment — no recorded deployed SHA, so every application service is rebuilt. Databases, volumes and persistent data are untouched."
    while IFS= read -r svc; do
      [ -n "$svc" ] && select_service "$svc"
    done <"$buildable"
    # A first deployment creates the whole stack, including the containers that
    # only pull an image.
    while IFS= read -r svc; do
      [ -n "$svc" ] && select_service "$svc"
    done <"$image_only"
    finalize_plan "$nginx_present"
    return 0
  fi

  local broad=0 matched file pkg_dir pkg_name pattern map_dir map_svc
  local changed_packages='' infra_files=''

  while IFS= read -r file; do
    [ -n "$file" ] || continue
    # A workspace's AGENTS.md is generated documentation with zero code impact
    # — the same exclusion tools/affected/index.mjs makes.
    case "$file" in
      AGENTS.md | */AGENTS.md) continue ;;
    esac
    case "$file" in
      "$CLAMAV_CONFIG_DIR"/*)
        PLAN_CLAMAV=1
        continue
        ;;
    esac

    # EVERY service built from the directory, never just the first one.
    # live-service and highlight-worker both build
    # apps/claw-live-service/Dockerfile; stopping at the first match rebuilt
    # live-service and left the worker silently on the old code (2026-11-29).
    matched=0
    while IFS='|' read -r map_dir map_svc; do
      case "$file" in
        "$map_dir"/*)
          select_service "$map_svc"
          matched=1
          ;;
      esac
    done <"$dir_map"
    [ "$matched" = "1" ] && continue

    for pattern in "${CONFIG_DIR_SERVICES[@]}"; do
      map_dir="${pattern%%|*}"
      map_svc="${pattern##*|}"
      case "$file" in
        "$map_dir"/*)
          # Only if that container is actually declared in this compose file.
          if grep -qx "$map_svc" "$image_only"; then
            select_service "$map_svc"
            matched=1
          fi
          break
          ;;
      esac
    done
    [ "$matched" = "1" ] && continue

    case "$file" in
      packages/*/*)
        pkg_dir="${file#packages/}"
        pkg_dir="${pkg_dir%%/*}"
        pkg_name="$(package_name_for_dir "$pkg_dir")"
        case "$changed_packages" in
          *" $pkg_name "*) ;;
          *) changed_packages="${changed_packages} ${pkg_name} " ;;
        esac
        continue
        ;;
      infra/nginx/nginx.conf | infra/nginx/locations.conf | infra/nginx/public-tls/maintenance.html | \
        infra/nginx/verified-crawlers/*)
        PLAN_NGINX_RELOAD=1
        continue
        ;;
      docker/docker-compose.prod.databases.yml | \
        docker/docker-compose.prod.ollama.yml | \
        docker/docker-compose.prod.ollama.gpu-nvidia.yml)
        infra_files="${infra_files}${file}"$'\n'
        continue
        ;;
      docker/docker-compose.prod.gpu-*.yml)
        # GPU overlays shape llamacpp-service only, and only under local-AI.
        if [ "$LOCAL_AI" = "true" ]; then
          select_service "llamacpp-service"
        fi
        continue
        ;;
      tsconfig*.json)
        broad=1
        PLAN_REASON="broad-impact change: $file"
        continue
        ;;
    esac

    for pattern in "${BROAD_IMPACT_PATHS[@]}"; do
      if [ "$file" = "$pattern" ]; then
        broad=1
        PLAN_REASON="broad-impact change: $file"
        break
      fi
    done
  done <"$CHANGED_FILES_FILE"

  if [ -n "$changed_packages" ]; then
    local consumers
    # Unquoted on purpose: the accumulated package names are split into
    # separate arguments. Package names never contain whitespace.
    # shellcheck disable=SC2086
    if consumers="$(dependency_consumers $changed_packages)"; then
      while IFS= read -r svc; do
        [ -n "$svc" ] && select_service "$svc"
      done <<<"$consumers"
    else
      broad=1
      PLAN_REASON="shared-package impact could not be resolved from $DEP_GRAPH_REL — rebuilding every application service (correctness over build count)"
    fi
  fi

  if [ "$broad" = "1" ]; then
    # A broad-impact change resets the selection built so far — including any
    # image-only service (grafana, prometheus, log-shipper) matched above via
    # CONFIG_DIR_SERVICES. $SVC_COMPOSE_REL is itself a BROAD_IMPACT_PATHS
    # entry, so a commit that DECLARES a new image-only service in the compose
    # file always trips this branch; if only $buildable were reselected here,
    # that service's own introducing commit could never create it, and no
    # later deploy would either, because its config directory would not
    # change again. Re-add image-only services too, so a broad-impact deploy
    # really does mean "every container the target commit still declares",
    # not "every container with a Dockerfile" (fixed 2026-09-24, ADR-115
    # Grafana never reached production because of this).
    PLAN_SELECTED='|'
    while IFS= read -r svc; do
      [ -n "$svc" ] && select_service "$svc"
    done <"$buildable"
    while IFS= read -r svc; do
      [ -n "$svc" ] && select_service "$svc"
    done <"$image_only"
  fi

  while IFS= read -r file; do
    [ -n "$file" ] && PLAN_INFRA_MANUAL+=("$file")
  done <<<"$(printf '%s' "$infra_files")"

  finalize_plan "$nginx_present"
}

# Orders the selection the way the target commit's compose file declares it and
# drops anything that is not a buildable service there.
finalize_plan() {
  local nginx_present="$1"
  local svc dockerfile profiles image sibling sibling_image
  # A rebuilt image must never leave a container on the old one: a selected
  # service that names a shared image selects every service naming it, however
  # it was selected (directory, package fan-out, or by name like the GPU
  # overlays). One pass suffices: a service's siblings are its whole image set.
  while IFS='|' read -r svc image _; do
    case "$PLAN_SELECTED" in
      *"|$svc|"*) ;;
      *) continue ;;
    esac
    while IFS='|' read -r sibling sibling_image _; do
      if [ "$sibling_image" = "$image" ]; then
        select_service "$sibling"
      fi
    done <"$IMAGES_FILE"
  done <"$IMAGES_FILE"

  while IFS='|' read -r svc dockerfile profiles; do
    [ -n "$svc" ] || continue
    # Belt and braces: nothing selected by any earlier path may outlive its
    # profile being off.
    service_profiles_active "$profiles" || continue
    if [ -z "$dockerfile" ]; then
      case "$PLAN_SELECTED" in
        *"|$svc|"*) PLAN_IMAGE_SERVICES+=("$svc") ;;
      esac
      continue
    fi
    case "$PLAN_SELECTED" in
      *"|$svc|"*) PLAN_SERVICES+=("$svc") ;;
    esac
  done <"$CATALOGUE_FILE"
  if [ "$PLAN_NGINX_RELOAD" = "1" ] && [ "$nginx_present" != "1" ]; then
    PLAN_NGINX_RELOAD=0
  fi
  plan_image_builds
}

# PLAN_BUILD_SERVICES: PLAN_SERVICES in order, minus every service whose image
# an earlier planned service already builds; PLAN_SHARED_IMAGES names each
# shared image and its services. Two services may name one image only when
# they build the same Dockerfile; anything else would run one service's code in
# the other's container, so the deploy refuses before anything is built.
plan_image_builds() {
  PLAN_BUILD_SERVICES=()
  PLAN_SHARED_IMAGES=()
  [ "${#PLAN_SERVICES[@]}" -gt 0 ] || return 0
  local order="$TMP_DIR/plan-order" kind value
  printf '%s\n' "${PLAN_SERVICES[@]}" >"$order"
  while IFS='|' read -r kind value; do
    case "$kind" in
      build) PLAN_BUILD_SERVICES+=("$value") ;;
      shared) PLAN_SHARED_IMAGES+=("$value") ;;
      conflict) die "$value — refusing to guess which code that image holds" ;;
    esac
  done < <(awk -F'|' '
    FILENAME == ARGV[1] { image[$1] = $2; dockerfile[$1] = $3; next }
    $0 == "" { next }
    !($0 in image) { print "build|" $0; next }
    {
      name = image[$0]
      if (!(name in owner)) {
        owner[name] = $0
        built_from[name] = dockerfile[$0]
        users[name] = $0
        images[++count] = name
        print "build|" $0
        next
      }
      if (built_from[name] != dockerfile[$0]) {
        print "conflict|" owner[name] " and " $0 " both name image " name " but build " built_from[name] " and " dockerfile[$0]
        next
      }
      users[name] = users[name] " " $0
    }
    END {
      for (i = 1; i <= count; i++) {
        if (index(users[images[i]], " ") > 0) print "shared|" images[i] ": " users[images[i]]
      }
    }
  ' "$IMAGES_FILE" "$order")
}

# Marks clamav for recreation when its block of the databases compose file differs between the two commits (the
# config directory is marked by compute_plan). A target that declares no clamav recreates nothing, and a first
# deployment compares nothing: the databases file is then the operator's to apply, as before.
plan_clamav_recreate() {
  local old="$1" new="$2"
  local snapshot="$TMP_DIR/databases.yml"
  local before after
  [ "$FIRST_DEPLOYMENT" = "1" ] && return 0
  if ! git show "$new:$DB_COMPOSE_REL" >"$snapshot" 2>/dev/null; then
    PLAN_CLAMAV=0
    return 0
  fi
  after="$(compose_service_definition "$snapshot" "$CLAMAV_SERVICE")"
  # A here-string, never a pipe: under pipefail `printf | grep -q` can race and read "no scanner declared".
  if ! grep -q "^  ${CLAMAV_SERVICE}:" <<<"$after"; then
    PLAN_CLAMAV=0
    return 0
  fi
  if [ -f "$CLAMAV_PENDING_FILE" ]; then
    PLAN_CLAMAV=1
    return 0
  fi
  grep -qx "$DB_COMPOSE_REL" "$CHANGED_FILES_FILE" || return 0
  git show "$old:$DB_COMPOSE_REL" >"$snapshot" 2>/dev/null || : >"$snapshot"
  before="$(compose_service_definition "$snapshot" "$CLAMAV_SERVICE")"
  if [ "$before" != "$after" ]; then
    PLAN_CLAMAV=1
  fi
}

# A Highlight scanner recreate that never turned healthy is planned again, whatever the diff says (a fix by revert,
# or a redeploy of the recorded SHA, shows no change of infra/clamav).
plan_pending_highlight_scanner() {
  [ -f "$HIGHLIGHT_PENDING_FILE" ] || return 0
  grep -qx "$HIGHLIGHT_SCANNER_SERVICE" "$TMP_DIR/image-only" || return 0
  case " ${PLAN_IMAGE_SERVICES[*]-} " in
    *" $HIGHLIGHT_SCANNER_SERVICE "*) ;;
    *) PLAN_IMAGE_SERVICES+=("$HIGHLIGHT_SCANNER_SERVICE") ;;
  esac
}

# Turning incident-service on changes the .env, not a tracked file, so the diff alone would never create it. While it is
# switched on and its container is not healthy (absent, or left behind by a failed first start), every deployment (a
# redeploy of the recorded SHA included) plans it, together with health-service, which reads the same switch at boot. The
# preflight then checks its values, database and certificate.
plan_pending_incident_service() {
  grep -qx "$INCIDENT_SERVICE" "$TMP_DIR/buildable" || return 0
  [ "$(database_container_state "claw-$INCIDENT_SERVICE")" != "healthy" ] || return 0
  local svc
  for svc in "$INCIDENT_SERVICE" health-service; do
    grep -qx "$svc" "$TMP_DIR/buildable" || continue
    case " ${PLAN_SERVICES[*]-} " in
      *" $svc "*) ;;
      *)
        PLAN_SERVICES+=("$svc")
        PLAN_BUILD_SERVICES+=("$svc")
        ;;
    esac
  done
}

# =============================================================================
# Local-AI + GPU resolution — same precedence rules as scripts/claw.sh
# =============================================================================
resolve_local_ai() {
  local value="${CLAW_LOCAL_AI:-}"
  if [ -z "$value" ] && [ -f "$ENV_FILE" ]; then
    value="$(grep -E '^CLAW_LOCAL_AI=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r' | tr '[:upper:]' '[:lower:]' || true)"
  fi
  case "$value" in
    true | 1 | yes) LOCAL_AI="true" ;;
    *) LOCAL_AI="false" ;;
  esac
}

# ACTIVE_PROFILES: the compose profiles live on this host, comma-separated —
# `local-ai` from LOCAL_AI, plus the scraper sidecars named by
# CLAW_SCRAPER_PROFILES (env override > production .env > none), validated
# against the same list scripts/claw.sh accepts. `local-ai` is never taken
# from CLAW_SCRAPER_PROFILES: only CLAW_LOCAL_AI controls it. `incident` comes from
# CLAW_INCIDENT_SERVICE=true alone; without it incident-service is neither built
# nor asked for its .env values, database or certificate name.
resolve_active_profiles() {
  ACTIVE_PROFILES=""
  if [ "$LOCAL_AI" = "true" ]; then
    ACTIVE_PROFILES="local-ai"
  fi
  local raw="${CLAW_SCRAPER_PROFILES:-}"
  if [ -z "$raw" ] && [ -f "$ENV_FILE" ]; then
    raw="$(grep -E '^CLAW_SCRAPER_PROFILES=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r' || true)"
  fi
  local name
  local -a requested=()
  IFS=',' read -r -a requested <<<"$raw"
  for name in "${requested[@]}"; do
    name="$(printf '%s' "$name" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
    case "$name" in
      crawl4ai | flaresolverr | firecrawl)
        ACTIVE_PROFILES="${ACTIVE_PROFILES:+$ACTIVE_PROFILES,}$name"
        ;;
      '') ;;
      *) printf 'WARNING: ignoring unknown CLAW_SCRAPER_PROFILES entry %s\n' "$name" >&2 ;;
    esac
  done
  local incident="${CLAW_INCIDENT_SERVICE:-}"
  if [ -z "$incident" ] && [ -f "$ENV_FILE" ]; then
    incident="$(grep -E '^CLAW_INCIDENT_SERVICE=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r' || true)"
  fi
  case "$(printf '%s' "$incident" | tr '[:upper:]' '[:lower:]')" in
    true | 1 | yes) ACTIVE_PROFILES="${ACTIVE_PROFILES:+$ACTIVE_PROFILES,}incident" ;;
  esac
}

# True when a service with this comma-separated profile list is deployable on
# this host: no profiles (always on), or at least one of them in
# ACTIVE_PROFILES. Names match whole — `crawl4ai` never matches
# `crawl4ai-extra`.
service_profiles_active() {
  local profiles="$1" profile
  [ -n "$profiles" ] || return 0
  local -a names=()
  IFS=',' read -r -a names <<<"$profiles"
  for profile in "${names[@]}"; do
    case ",${ACTIVE_PROFILES:-}," in
      *",$profile,"*) return 0 ;;
    esac
  done
  return 1
}

# The GPU overlays exist solely to give llamacpp-service device access, so they
# are only consulted when the local-AI profile is live. Recreating that
# container without the overlay would silently strip its GPU passthrough.
resolve_gpu_overlay() {
  GPU_OVERLAY_FILE=""
  GPU_VENDOR="none"
  [ "$LOCAL_AI" = "true" ] || return 0

  local nvidia="$PROJECT_ROOT/docker/docker-compose.prod.gpu-nvidia.yml"
  local rocm="$PROJECT_ROOT/docker/docker-compose.prod.gpu-rocm.yml"
  local vulkan="$PROJECT_ROOT/docker/docker-compose.prod.gpu-vulkan.yml"

  if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1 && [ -f "$nvidia" ]; then
    GPU_VENDOR="nvidia"
    GPU_OVERLAY_FILE="$nvidia"
  elif [ -e /dev/kfd ] && [ -d /dev/dri ] && [ -f "$rocm" ]; then
    GPU_VENDOR="rocm"
    GPU_OVERLAY_FILE="$rocm"
  elif [ -d /dev/dri ] && ls /dev/dri/render* >/dev/null 2>&1 && [ -f "$vulkan" ]; then
    GPU_VENDOR="vulkan"
    GPU_OVERLAY_FILE="$vulkan"
  fi
}

# =============================================================================
# Locking — two deployments must never run against this host at once
# =============================================================================
# What the lock holder was doing, read from the status document it maintains.
# Purely diagnostic: a missing or half-written file degrades to "unknown".
lock_holder_hint() {
  local target phase started
  if [ ! -f "$DEPLOYMENT_STATUS_FILE" ]; then
    printf 'holder unknown — no deployment status recorded'
    return 0
  fi
  target="$(sed -nE 's/.*"targetSha":"([^"]*)".*/\1/p' "$DEPLOYMENT_STATUS_FILE" | head -n 1)"
  phase="$(sed -nE 's/.*"phase":"([^"]*)".*/\1/p' "$DEPLOYMENT_STATUS_FILE" | head -n 1)"
  started="$(sed -nE 's/.*"startedAt":"([^"]*)".*/\1/p' "$DEPLOYMENT_STATUS_FILE" | head -n 1)"
  printf 'holder: target=%s phase=%s started=%s' \
    "${target:-unknown}" "${phase:-unknown}" "${started:-unknown}"
}

acquire_lock() {
  mkdir -p "$STATE_DIR"
  if command -v flock >/dev/null 2>&1; then
    exec 200>"$LOCK_FILE"
    # Never one long silent block: waiting in short slices keeps the SSH channel
    # alive and tells the operator what is holding the lock. Silence here is
    # what made a stuck deployment look like a dead connection.
    local waited=0 slice="$LOCK_HEARTBEAT_SECONDS"
    if [ "$LOCK_WAIT_SECONDS" -lt "$slice" ]; then
      slice="$LOCK_WAIT_SECONDS"
    fi
    while ! flock -w "$slice" 200; do
      waited=$((waited + slice))
      if [ "$waited" -ge "$LOCK_WAIT_SECONDS" ]; then
        die "another deployment holds $LOCK_FILE (waited ${LOCK_WAIT_SECONDS}s) — $(lock_holder_hint)"
      fi
      log "Waiting for the deploy lock: ${waited}s of ${LOCK_WAIT_SECONDS}s — $(lock_holder_hint)"
    done
    return 0
  fi

  # flock is not installed. mkdir is atomic on every POSIX filesystem, so it is
  # a correct substitute; the recorded PID lets a crashed deploy be reclaimed.
  local waited=0 holder
  until mkdir "$LOCK_DIR" 2>/dev/null; do
    holder="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
    if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
      err "reclaiming the deploy lock from dead process $holder"
      rm -f "$LOCK_DIR/pid" 2>/dev/null || true
      rmdir "$LOCK_DIR" 2>/dev/null || true
      continue
    fi
    if [ "$waited" -ge "$LOCK_WAIT_SECONDS" ]; then
      die "another deployment holds $LOCK_DIR (waited ${LOCK_WAIT_SECONDS}s) — $(lock_holder_hint)"
    fi
    sleep 5
    waited=$((waited + 5))
    if [ "$LOCK_HEARTBEAT_SECONDS" -gt 0 ] && [ $((waited % LOCK_HEARTBEAT_SECONDS)) -eq 0 ]; then
      log "Waiting for the deploy lock: ${waited}s of ${LOCK_WAIT_SECONDS}s — $(lock_holder_hint)"
    fi
  done
  printf '%s\n' "$$" >"$LOCK_DIR/pid"
  LOCK_DIR_HELD=1
}

# =============================================================================
# Preflight
# =============================================================================
preflight() {
  [ -d "$PROJECT_ROOT" ] || die "production checkout $PROJECT_ROOT does not exist"
  git -C "$PROJECT_ROOT" rev-parse --git-dir >/dev/null 2>&1 ||
    die "$PROJECT_ROOT is not a git repository"
  [ -f "$PROJECT_ROOT/$SVC_COMPOSE_REL" ] ||
    die "$PROJECT_ROOT/$SVC_COMPOSE_REL is missing — wrong checkout?"
  [ -f "$ENV_FILE" ] ||
    die "$ENV_FILE is missing. Production configuration is host-local and never committed; restore it before deploying."
  [ -r "$ENV_FILE" ] || die "$ENV_FILE exists but is not readable by $(id -un)"

  case "$DEPLOYMENT_WORKFLOW_URL" in
    '' | https://github.com/*) ;;
    *) die "CLAW_DEPLOY_WORKFLOW_URL must be an https://github.com/ URL" ;;
  esac

  command -v timeout >/dev/null 2>&1 || die "timeout (GNU coreutils) is not installed"
  command -v docker >/dev/null 2>&1 || die "docker is not installed"
  docker version >/dev/null 2>&1 ||
    die "cannot reach the Docker daemon as $(id -un) — is the user in the docker group?"
  docker compose version >/dev/null 2>&1 ||
    die "docker compose v2 is unavailable (\`docker compose version\` failed)"
}

# Health of one database container by name: its healthcheck verdict, or its
# plain state when it has none; `absent` when no such container exists. A
# function of its own so the rehearsal and the unit tests can stand in for Docker.
database_container_state() {
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$1" 2>/dev/null 200>&- || printf 'absent'
}

# Whether a PEM certificate lists a DNS subject alternative name. 0 = yes,
# 1 = no (or no readable certificate), 2 = cannot tell because openssl is absent.
# A function of its own so the unit tests can stand in for the certificate.
certificate_has_san() {
  local cert="$1" san="$2"
  command -v openssl >/dev/null 2>&1 || return 2
  [ -r "$cert" ] || return 1
  openssl x509 -in "$cert" -noout -ext subjectAltName 2>/dev/null | tr ',' '\n' |
    grep -qE "DNS:${san}[[:space:]]*\$"
}

# New services arrive with new secrets and often a database of their own. The
# deploy never creates .env values and never starts databases, so a service
# introduced by this commit would otherwise be built, recreated and then
# crash-loop on a missing key for the whole health timeout. This refuses BEFORE
# anything is built or recreated, names the variables (never their values) and
# prints the exact fix. The rules live in scripts/prod-required-env.manifest,
# read AS OF THE TARGET COMMIT like the compose file; the validation is the
# target commit's own scripts/ensure-prod-env.sh --check, so the deploy and the
# operator's fix command can never disagree.
assert_required_production_config() {
  local new_sha="$1"
  local manifest="$TMP_DIR/prod-required-env.manifest"
  local ensure="$TMP_DIR/ensure-prod-env.sh"
  local touched="" svc
  for svc in ${PLAN_SERVICES[@]+"${PLAN_SERVICES[@]}"} ${PLAN_IMAGE_SERVICES[@]+"${PLAN_IMAGE_SERVICES[@]}"}; do
    touched="${touched:+$touched }$svc"
  done
  [ -n "$touched" ] || return 0

  # A commit that predates the manifest has no new requirements to enforce.
  git show "$new_sha:scripts/prod-required-env.manifest" >"$manifest" 2>/dev/null || return 0
  git show "$new_sha:scripts/ensure-prod-env.sh" >"$ensure" 2>/dev/null ||
    die "the target commit has scripts/prod-required-env.manifest but no scripts/ensure-prod-env.sh"

  section "Checking required production configuration..."
  local report
  if ! report="$(bash "$ensure" --check --env "$ENV_FILE" --manifest "$manifest" --services "$touched" 2>&1)"; then
    printf '%s\n' "$report" | grep -E '^(MISSING|INVALID)' | sed 's/^/  /' >&2 || true
    die "the production .env ($ENV_FILE) is missing or has unusable values the services in this rollout need (listed above, names only). Nothing was built or restarted. Fix: bash scripts/ensure-prod-env.sh --env $ENV_FILE  (appends only what is missing, never overwrites), then re-run. See docs/11-runbooks/add-a-service-to-production.md"
  fi
  log "  .env values present and valid for: $touched"

  local rule_service rule_name rule_kind rule_arg state san_status
  while IFS='|' read -r rule_service rule_name rule_kind rule_arg || [ -n "${rule_service:-}" ]; do
    case "${rule_service:-}" in '' | \#*) continue ;; esac
    case " $touched " in *" $rule_service "*) ;; *) continue ;; esac
    case "$rule_kind" in
      database)
        state="$(database_container_state "$rule_arg")"
        if [ "$state" != "healthy" ]; then
          # The checkout still holds the PREVIOUS commit, which does not define a
          # database this commit introduces, so the fix reads the target's file.
          die "$rule_service needs its database container $rule_arg, which is '$state' (expected healthy). Automated deployment never starts databases. Nothing was built or restarted. Fix: git -C $PROJECT_ROOT show $new_sha:$DB_COMPOSE_REL >/tmp/claw-databases.yml && docker compose --env-file $ENV_FILE -p claw -f /tmp/claw-databases.yml up -d ${rule_arg#claw-}  (that one database only), wait until it is healthy, then re-run. See docs/11-runbooks/add-a-service-to-production.md"
        fi
        log "  database $rule_arg is healthy"
        ;;
      cert-san)
        # nginx verifies every upstream certificate (proxy_ssl_verify on), so a
        # service whose hostname is not a SAN of certs/claw.crt answers 502 even
        # though it is healthy. The certificate is host state, like .env.
        san_status=0
        certificate_has_san "$PROJECT_ROOT/certs/claw.crt" "$rule_arg" || san_status=$?
        case "$san_status" in
          0) log "  certificate covers $rule_arg" ;;
          2) err "  WARNING: openssl is unavailable, so the certificate cannot be checked for $rule_arg" ;;
          *) die "$PROJECT_ROOT/certs/claw.crt does not list $rule_arg as a subject alternative name, so nginx would refuse $rule_service upstream (502). Nothing was built or restarted. Fix: re-issue the certificate with the target commit's scripts/install-tls.sh in a maintenance window and restart nginx and the services (they read it only at boot). See docs/11-runbooks/add-a-service-to-production.md" ;;
        esac
        ;;
    esac
  done <"$manifest"
}

# Refuse to run over unexpected TRACKED modifications. Untracked files are the
# normal state of this host — .env, certs/, .deploy/ and the generated
# infra/nginx/public-tls/*.conf all live here and must survive untouched — so
# they are deliberately NOT treated as dirt. Submodules are ignored: no compose
# service builds from apps/claw-coding-agent.
assert_clean_tree() {
  local dirty
  dirty="$(git -C "$PROJECT_ROOT" status --porcelain --untracked-files=no --ignore-submodules=all)"
  if [ -n "$dirty" ]; then
    err ""
    err "The production checkout has uncommitted changes to TRACKED files:"
    err ""
    printf '%s\n' "$dirty" >&2
    err ""
    err "Deployment will not overwrite them. Inspect and resolve on the server:"
    err "  cd $PROJECT_ROOT && git diff"
    die "dirty working tree"
  fi
}

# =============================================================================
# Compose wrapper + health verification
# =============================================================================
# Every docker invocation closes fd 200, the deploy lock. bash hands open file
# descriptors to its children, so without this a build that outlives the
# deployment keeps holding the lock — which is precisely how one wedged build
# blocked production releases for two days.
compose() {
  docker compose "${COMPOSE_ARGS[@]}" "$@" 200>&-
}

# `timeout` cannot run a shell function, so this mirrors compose() instead of
# wrapping it. The cap is on the whole build, not on one step: BuildKit can wedge
# a single RUN layer with no output and no worker process, and the deployment
# holds the lock for as long as compose refuses to return.
#
# BuildKit bakes all requested services as one graph, so this function receives
# exactly one service. Keep Compose's service parallelism explicit as well.
# --foreground keeps the build in this deployment's process group. Without it
# `timeout` moves the build into a group of its own, where the orphan guard's
# group signal cannot reach it.
compose_build_bounded() {
  local timeout_seconds="$1"
  shift
  timeout --foreground --kill-after=60 "$timeout_seconds" \
    docker compose --parallel "$BUILD_PARALLEL_LIMIT" "${COMPOSE_ARGS[@]}" build --pull "$@" 200>&-
}

container_state() {
  docker inspect \
    --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}nohealth:{{.State.Status}}{{end}}' \
    "$1" 2>/dev/null 200>&- || printf 'missing'
}

# Docker increments RestartCount only when the main process EXITED and the
# restart policy brought it back. A container that boots correctly never
# increments it, so a rising count is decisive evidence of a crash loop rather
# than a slow start.
#
# This matters because a crash-looping container with a declared healthcheck
# reports health "starting" forever — never "unhealthy" — so the poll below had
# no way to tell it apart from a service that is merely slow, and burned the
# whole 420s timeout per service. A chat-service replica dying on an ESM
# ReferenceError restarts every ~2s, so the deploy spent 20+ minutes to report a
# failure that was certain within 30 seconds (2026-09-02).
container_restart_count() {
  docker inspect --format '{{.State.RestartCount}}' "$1" 2>/dev/null 200>&- || printf '0'
}

# Every replica of a service, newest last. One line per container id.
service_container_ids() {
  compose ps -q "$1" 2>/dev/null || true
}

# Waits for EVERY replica, not just the first.
#
# This used to take `head -1`, which on a scaled service reported the whole
# deployment healthy as soon as replica 1 came up — the other replicas could be
# crash-looping on a bad image and the rollout would still be recorded a success.
# Waits for ONE container, by id. Used during a rolling replace, where the
# service's other replicas are still running the OLD image and must not be
# consulted — see rolling_recreate_service for why that distinction is
# load-bearing rather than cosmetic.
wait_for_container_health() {
  local cid="$1" label="$2"
  local deadline=$(($(date +%s) + HEALTH_TIMEOUT_SECONDS))
  local state='unknown' stable=0 restarts

  while [ "$(date +%s)" -lt "$deadline" ]; do
    restarts="$(container_restart_count "$cid")"
    if [ "${restarts:-0}" -ge "$CRASH_LOOP_RESTARTS" ]; then
      printf '%s -> crash-looping (%s restarted %s times)\n' "$label" "$cid" "$restarts"
      printf '  last log lines from %s:\n' "$cid"
      docker logs --tail 20 "$cid" 2>&1 200>&- | sed 's/^/    /' || true
      return 1
    fi

    state="$(container_state "$cid")"
    case "$state" in
      healthy)
        printf '%s -> healthy (%s)\n' "$label" "$cid"
        return 0
        ;;
      unhealthy)
        printf '%s -> unhealthy (%s)\n' "$label" "$cid"
        printf '  last log lines from %s:\n' "$cid"
        docker logs --tail 20 "$cid" 2>&1 200>&- | sed 's/^/    /' || true
        return 1
        ;;
      nohealth:running)
        # No healthcheck declared. "Running" is not evidence on its own, so
        # require it to hold across two consecutive polls.
        stable=$((stable + 1))
        if [ "$stable" -ge 2 ]; then
          printf '%s -> running (%s, no healthcheck declared)\n' "$label" "$cid"
          return 0
        fi
        ;;
      missing)
        printf '%s -> container disappeared (%s)\n' "$label" "$cid"
        return 1
        ;;
      *) stable=0 ;;
    esac
    sleep 5
  done

  printf '%s -> TIMEOUT after %ss (last state: %s)\n' "$label" "$HEALTH_TIMEOUT_SECONDS" "$state"
  return 1
}

wait_for_service_health() {
  local service="$1"
  local deadline=$(($(date +%s) + HEALTH_TIMEOUT_SECONDS))
  local cid state='unknown' stable=0 ids total ready saw_nohealth restarts

  while [ "$(date +%s)" -lt "$deadline" ]; do
    ids="$(service_container_ids "$service")"
    if [ -z "$ids" ]; then
      sleep 3
      continue
    fi

    total=0
    ready=0
    saw_nohealth=0
    for cid in $ids; do
      total=$((total + 1))

      # Fail fast on a crash loop. A container that has exited and been
      # restarted this many times is not starting slowly, and waiting out the
      # remaining timeout only delays a certain failure.
      restarts="$(container_restart_count "$cid")"
      if [ "${restarts:-0}" -ge "$CRASH_LOOP_RESTARTS" ]; then
        printf '%s -> crash-looping (%s restarted %s times)\n' "$service" "$cid" "$restarts"
        printf '  last log lines from %s:\n' "$cid"
        docker logs --tail 20 "$cid" 2>&1 200>&- | sed 's/^/    /' || true
        return 1
      fi

      state="$(container_state "$cid")"
      case "$state" in
        healthy) ready=$((ready + 1)) ;;
        unhealthy)
          printf '%s -> unhealthy (%s)\n' "$service" "$cid"
          return 1
          ;;
        nohealth:running)
          ready=$((ready + 1))
          saw_nohealth=1
          ;;
        *) ;;
      esac
    done

    if [ "$ready" -eq "$total" ] && [ "$total" -gt 0 ]; then
      if [ "$saw_nohealth" = "1" ]; then
        # No healthcheck declared (nginx). "Running" is not evidence on its own
        # — a crash-looping container is momentarily running too — so require
        # the state to hold across two consecutive polls.
        stable=$((stable + 1))
        if [ "$stable" -ge 2 ]; then
          printf '%s -> running, %s replica(s) (no healthcheck declared)\n' "$service" "$total"
          return 0
        fi
      else
        printf '%s -> healthy, %s replica(s)\n' "$service" "$total"
        return 0
      fi
    else
      stable=0
    fi
    sleep 5
  done

  printf '%s -> TIMEOUT after %ss (last state: %s)\n' "$service" "$HEALTH_TIMEOUT_SECONDS" "$state"
  return 1
}

# The one place a container is removed: a single replica of the service being
# deployed or rolled back, so that compose creates its replacement.
# It is stopped first, with the container's own stop timeout (stop_grace_period): `rm -f` alone is a
# SIGKILL, which gave a chat replica no time to finish or hand back the answers it was writing, and
# those were found again only when their lease ran out. A stopped container is then removed as before.
remove_replica() {
  local id="$1"
  docker stop "$id" >/dev/null 2>&1 200>&- || true
  docker rm -f "$id" >/dev/null 2>&1 200>&- || true
}

# Replaces a scaled service's containers ONE AT A TIME.
#
# Compose has no rolling restart outside swarm: `up -d` recreates every replica
# together, which drops every in-flight stream and makes chat unavailable on
# every release. Removing one container and letting compose refill the gap with
# `--no-recreate` leaves the surviving replicas serving traffic throughout, so
# the only cost is a slower rollout.
rolling_recreate_service() {
  local service="$1"
  local ids id index=0 total before after fresh

  ids="$(service_container_ids "$service")"
  total="$(printf '%s\n' "$ids" | grep -c . || true)"

  log "Rolling $service across $total replica(s), one at a time."
  for id in $ids; do
    index=$((index + 1))
    log "  replica $index/$total: replacing $id"

    before="$(service_container_ids "$service" | grep -v "^${id}$" || true)"
    remove_replica "$id"
    # --no-recreate leaves the replicas still serving traffic untouched;
    # compose creates only the missing one, on the new image.
    if ! compose up -d --no-deps --no-build --no-recreate "$service"; then
      dump_diagnostics "$service"
      return 1
    fi

    # Wait for the replica JUST created, not for the service as a whole.
    #
    # The whole-service wait deadlocked the one situation a deploy exists to
    # resolve: mid-rollout the untouched replicas are still on the OLD image,
    # so if that image is broken they report unhealthy and abort the rollout
    # before the new replica has even finished booting. Production could then
    # never be repaired by deploying the fix — on 2026-09-02 a chat-service
    # rollout failed 1 second after creating a healthy new replica, because a
    # not-yet-replaced old one was unhealthy. Every replica is still proven
    # healthy: the ones replaced earlier in this loop were each waited for, and
    # the whole service is re-checked once the loop finishes.
    after="$(service_container_ids "$service")"
    fresh="$(printf '%s\n' "$after" | grep -vxF -f <(printf '%s\n' "$before") || true)"
    fresh="$(printf '%s\n' "$fresh" | grep -m1 . || true)"

    if [ -z "$fresh" ]; then
      printf '%s -> compose created no replacement for %s\n' "$service" "$id"
      dump_diagnostics "$service"
      return 1
    fi
    if ! wait_for_container_health "$fresh" "$service replica $index/$total"; then
      dump_diagnostics "$service"
      return 1
    fi
  done

  # Every replica now runs the new image, so the whole-service assertion is
  # meaningful again — and it is what proves the rollout, not the per-replica
  # waits above.
  if ! wait_for_service_health "$service"; then
    dump_diagnostics "$service"
    return 1
  fi
  return 0
}

dump_diagnostics() {
  local service="$1"
  err ""
  err "─── docker compose ps ───────────────────────────────────────────────"
  compose ps >&2 || true
  err ""
  err "─── last 200 log lines: $service ────────────────────────────────────"
  compose logs --tail=200 --no-color "$service" >&2 || true
  err ""
}

# =============================================================================
# Rollback — a failed deployment puts the previous images back
# =============================================================================
# `compose build` moves an image's :latest tag BEFORE any container is replaced.
# Until 2026-12-10 nothing remembered what it had pointed at, so a failed
# deployment left the broken image under :latest and the broken containers
# running (v1.239.0: auth-service crash-looped until the next release).

# The image a service builds: its own `image:`, else compose's <project>-<service>.
service_image_ref() {
  local images_file="$1" service="$2" image
  image="$(awk -F'|' -v want="$service" '$1 == want { print $2; exit }' "$images_file")"
  printf '%s' "${image:-$COMPOSE_PROJECT-$service}"
}

image_repository() {
  case "${1##*/}" in
    *:*) printf '%s' "${1%:*}" ;;
    *) printf '%s' "$1" ;;
  esac
}

# The id of an image that exists, or nothing.
image_id() {
  docker image inspect --format '{{.Id}}' "$1" 2>/dev/null 200>&- || true
}

# Every container of a service, running or not.
service_all_container_ids() {
  compose ps -a -q "$1" 2>/dev/null || true
}

# =============================================================================
# Price floor
# =============================================================================
# "<Dockerfile> <file that holds the fence>" of a floor service, or nothing.
price_floor_files() {
  case " $PRICE_FLOOR_SERVICES " in *" $1 "*) ;; *) return 0 ;; esac
  case "$1" in
    auth-service)
      printf '%s %s' apps/claw-auth-service/Dockerfile \
        apps/claw-auth-service/src/modules/deep-research-allowance/constants/deep-research-price-policy.constants.ts
      ;;
    research-service | research-worker | research-browser)
      printf '%s %s' apps/claw-research-service/Dockerfile \
        apps/claw-research-service/src/modules/deep-research/constants/deep-price-policy.constants.ts
      ;;
    chat-service)
      printf '%s %s' apps/claw-chat-service/Dockerfile \
        apps/claw-chat-service/src/modules/chat-messages/utilities/deep-research-funding.utility.ts
      ;;
  esac
}

# The rules a Dockerfile declares as of one commit ("1" or "1,2"), or nothing.
price_rules_of_commit() {
  git show "$1:$2" 2>/dev/null |
    sed -n "s/^LABEL ${PRICE_FLOOR_LABEL//./\\.}=\"\([0-9][0-9,]*\)\"[[:space:]]*\$/\1/p" |
    tail -n 1 || true
}

# Refuses a target that cannot fence a newer price rule, before anything moves.
# Ancestry alone is not enough: a commit that reverts the fences still descends
# from them, so the label and the fence file are read from the target itself.
assert_price_floor_target() {
  local new_sha="$1" service files dockerfile fence rules rule
  local refused="Nothing was built or restarted. CLAW_DEPLOY_ALLOW_ROLLBACK does not skip this (docs/PRODUCTION_DEPLOYMENT.md, 2.5b)."
  PRICE_FLOOR_NEWER_RULE=0
  for service in $PRICE_FLOOR_SERVICES; do
    compose_defines_service "$COMPOSE_SNAPSHOT" "$service" || continue
    files="$(price_floor_files "$service")"
    dockerfile="${files%% *}"
    fence="${files#* }"
    git merge-base --is-ancestor "$PRICE_FLOOR_COMMIT" "$new_sha" 2>/dev/null ||
      die "price floor: $new_sha does not contain $PRICE_FLOOR_COMMIT, so its images cannot fence a newer deep research price rule. $refused"
    rules="$(price_rules_of_commit "$new_sha" "$dockerfile")"
    [ -n "$rules" ] ||
      die "price floor: $dockerfile of $new_sha has no $PRICE_FLOOR_LABEL label. $refused"
    git cat-file -e "$new_sha:$fence" 2>/dev/null ||
      die "price floor: $new_sha has no $fence, so $service would not fence a newer price rule. $refused"
    for rule in ${rules//,/ }; do
      [ "$rule" -le 1 ] || PRICE_FLOOR_NEWER_RULE=1
    done
  done
}

# Whether an image without the label may still be a rollback target. Only while
# the recorded release declares none either: the deployment that first ships the
# labels failed, so what runs is older than them, and no release that can start
# a newer rule has ever been healthy (assert_price_floor_running refuses it).
# An unknown previous release counts as labelled.
set_price_floor_strictness() {
  local old_sha="$1" service files
  PRICE_FLOOR_STRICT=1
  [ -n "$old_sha" ] || return 0
  for service in $PRICE_FLOOR_SERVICES; do
    files="$(price_floor_files "$service")"
    [ -z "$(price_rules_of_commit "$old_sha" "${files%% *}")" ] || return 0
  done
  PRICE_FLOOR_STRICT=0
}

image_price_rules() {
  docker image inspect --format "{{with .Config.Labels}}{{index . \"$PRICE_FLOOR_LABEL\"}}{{end}}" "$1" 2>/dev/null 200>&- || true
}

# A release that declares a rule above 1 is deployed only when every container
# of those services, stopped ones too, already runs a labelled image: none of
# them can then take a job of the new rule with the old prices. Unreadable
# counts as unlabelled.
assert_price_floor_running() {
  local service cid ids image old=''
  [ "$PRICE_FLOOR_NEWER_RULE" = "1" ] || return 0
  for service in $PRICE_FLOOR_SERVICES; do
    compose_defines_service "$COMPOSE_SNAPSHOT" "$service" || continue
    ids="$(compose ps -a -q "$service")" ||
      die "price floor: cannot list the containers of $service. Nothing was built or restarted."
    for cid in $ids; do
      image="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null 200>&- || true)"
      if [ -z "$image" ] || [ -z "$(image_price_rules "$image")" ]; then
        old="$old $service"
        break
      fi
    done
  done
  [ -z "$old" ] ||
    die "price floor: this release can start a newer price rule, but these still run images without $PRICE_FLOOR_LABEL:$old. Nothing was built or restarted. Deploy a release that rebuilds them first (docs/PRODUCTION_DEPLOYMENT.md, 2.5b)."
}

# Whether an image exists and may be rolled back to. floor=1 for a floor service.
usable_rollback_image() {
  local floor="$1" image="$2"
  [ -n "$image" ] && [ -n "$(image_id "$image")" ] || return 1
  [ "$floor" = "1" ] && [ "$PRICE_FLOOR_STRICT" = "1" ] || return 0
  [ -n "$(image_price_rules "$image")" ] && return 0
  log "  price floor: $image has no $PRICE_FLOOR_LABEL label and is never rolled back to"
  return 1
}

# Sets ROLLBACK_CHOICE to the image one image name goes back to, and tags it
# <name>:claw-rollback so the build cannot leave it untagged and an image prune
# cannot remove it. Best first: what runs healthy now; what an earlier
# deployment kept (so an already broken service does not become the "previous
# version"); what runs, healthy or not; what the name points at.
choose_rollback_image() {
  local ref="$1" healthy="$2" running="$3" floor="${4:-0}"
  local keep why=''
  keep="$(image_repository "$ref"):$ROLLBACK_TAG"
  ROLLBACK_CHOICE=''
  if usable_rollback_image "$floor" "$healthy"; then
    ROLLBACK_CHOICE="$healthy"
    why="running and healthy"
  elif usable_rollback_image "$floor" "$(image_id "$keep")"; then
    ROLLBACK_CHOICE="$(image_id "$keep")"
    why="kept by an earlier deployment; nothing healthy runs now"
  elif usable_rollback_image "$floor" "$running"; then
    ROLLBACK_CHOICE="$running"
    why="running, but it was NOT healthy before this deployment"
  elif usable_rollback_image "$floor" "$(image_id "$ref")"; then
    ROLLBACK_CHOICE="$(image_id "$ref")"
    why="what $ref points at; no container runs it"
  fi
  if [ -z "$ROLLBACK_CHOICE" ]; then
    log "  $ref: no previous image to go back to"
    return 0
  fi
  if ! docker tag "$ROLLBACK_CHOICE" "$keep" >/dev/null 2>&1 200>&-; then
    err "  WARNING: could not tag $ROLLBACK_CHOICE as $keep"
  fi
  log "  $ref: $ROLLBACK_CHOICE ($why)"
}

# Before the build: which containers each planned service has, and which image
# it goes back to.
snapshot_rollback_images() {
  ROLLBACK_IMAGE=()
  ROLLBACK_CONTAINERS=()
  [ "${#PLAN_SERVICES[@]}" -gt 0 ] || return 0
  section "Remembering the running images, to put back if this deployment fails..."

  local service ref cid image floor
  local -A healthy=() running=() chosen=()
  for service in "${PLAN_SERVICES[@]}"; do
    ref="$(service_image_ref "$IMAGES_FILE" "$service")"
    ROLLBACK_CONTAINERS[$service]="$(service_all_container_ids "$service" | tr '\n' ' ')"
    for cid in ${ROLLBACK_CONTAINERS[$service]}; do
      image="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null 200>&- || true)"
      [ -n "$image" ] || continue
      running[$ref]="$image"
      case "$(container_state "$cid")" in
        healthy | nohealth:running) healthy[$ref]="$image" ;;
      esac
    done
  done
  for service in "${PLAN_SERVICES[@]}"; do
    ref="$(service_image_ref "$IMAGES_FILE" "$service")"
    if [ -z "${chosen[$ref]+seen}" ]; then
      floor=0
      [ -z "$(price_floor_files "$service")" ] || floor=1
      choose_rollback_image "$ref" "${healthy[$ref]:-}" "${running[$ref]:-}" "$floor"
      chosen[$ref]="$ROLLBACK_CHOICE"
    fi
    ROLLBACK_IMAGE[$service]="${chosen[$ref]}"
  done
}

# The containers of a service that did not exist before this deployment.
containers_created_since_snapshot() {
  local service="$1" cid
  for cid in $(service_all_container_ids "$service"); do
    case " ${ROLLBACK_CONTAINERS[$service]:-} " in
      *" $cid "*) ;;
      *) printf '%s ' "$cid" ;;
    esac
  done
}

# `<service>: <migration>` for every migration a new container logged applying
# (the entrypoint runs tools/prisma/migrate-service.mjs before the service starts, which prints
# `[migrate] applied <migration>` for each one).
applied_migrations() {
  local service="$1" cid
  shift
  for cid in "$@"; do
    docker logs "$cid" 2>&1 200>&- |
      sed -nE "s/.*\[migrate\] applied ([^[:space:]]+).*/$service: \\1/p"
  done
}

# The migrations this release ships: the ops.json (it holds the SQL) of every changed migration folder that the commit
# really has. CHANGED_FILES_FILE also lists deleted files; a deleted migration is not a shipped one.
#
# shipped_migrations <commit that holds the migrations>
shipped_migrations() {
  local commit="$1" path
  grep -E '^apps/[^/]+/prisma/migrations/app/[^/]+/ops\.json$' "$CHANGED_FILES_FILE" 2>/dev/null |
    while IFS= read -r path; do
      if git cat-file -e "$commit:$path" 2>/dev/null; then printf '%s\n' "$path"; fi
    done || true
}

# A migration that only adds can still stop the previous image: its Prisma client refuses a whole query when one row
# holds an enum value it does not know (FILE_TRANSFORM, 2026-12-22: a rolled-back auth-service could read no plan).
# The value and the rows therefore belong in two releases. When one release carries both, it ships
# scripts/rollback/<migration>.sql. This deployer never runs that file, because it never reverses a migration; it names
# it, so that a person can.
#
# report_unreadable_rows <commit that holds the migrations>
report_unreadable_rows() {
  local commit="$1" shipped path app migration
  shipped="$(shipped_migrations "$commit")"
  # shellcheck disable=SC2046
  for path in $shipped; do
    app="${path%%/prisma/*}"
    migration="$(basename "$(dirname "$path")")"
    git cat-file -e "$commit:scripts/rollback/$migration.sql" 2>/dev/null || continue
    # Without a new value in this change, the image that goes back knows them all.
    git grep -q 'ADD VALUE' "$commit" -- $(printf '%s\n' "$shipped" | grep -F "$app/") || continue
    err "  THE OLDER IMAGE CANNOT READ the rows $migration wrote. Run this file by hand NOW"
    err "  (docs/PRODUCTION_DEPLOYMENT.md, 2.5a): git show $commit:scripts/rollback/$migration.sql"
  done
}

report_migrations() {
  local applied="$1" shipped
  report_unreadable_rows "$DEPLOYMENT_TARGET_SHA"
  shipped="$(shipped_migrations "$DEPLOYMENT_TARGET_SHA")"
  if [ -n "$applied" ]; then
    err "  DATABASE MIGRATIONS RAN during this deployment and were NOT reversed:"
    printf '%s\n' "$applied" | sed 's/^/    /' >&2
    err "  The previous images now run against the migrated database. If one misbehaves, fix forward."
  elif [ -n "$shipped" ]; then
    err "  This release carries database migrations. No new container logged applying one, but check the"
    err "  database before assuming none ran. Nothing was reversed:"
    printf '%s\n' "$shipped" | sed 's/^/    /' >&2
  else
    log "  Database: no migration is part of this release or was logged by a new container."
  fi
}

# Replaces, one at a time, only the replicas this deployment created: the ones it
# never reached still serve the previous image and are left alone.
rollback_replicas() {
  local service="$1" id before fresh
  shift
  for id in "$@"; do
    before="$(service_all_container_ids "$service" | grep -vxF "$id" || true)"
    remove_replica "$id"
    compose up -d --no-deps --no-build --no-recreate "$service" || return 1
    fresh="$(service_all_container_ids "$service" | grep -vxF -f <(printf '%s\n' "$before") | grep -m1 . || true)"
    if [ -n "$fresh" ]; then
      wait_for_container_health "$fresh" "$service (rollback)" || true
    fi
  done
  # A replica that was removed and never replaced.
  compose up -d --no-deps --no-build --no-recreate "$service"
}

# Runs from the EXIT trap of a deployment that failed after the build started.
# It never changes the exit status: a rolled-back deployment is a failed one.
perform_rollback() {
  ROLLBACK_ARMED=0
  # A second signal, or a reader that has gone away, must not stop it half way.
  trap '' TERM INT HUP PIPE
  set +e

  local failed_phase="$DEPLOYMENT_PHASE" failed_service="$DEPLOYMENT_CURRENT_SERVICE"
  local old_sha="$DEPLOYMENT_PREVIOUS_SHA"
  local service ref old_ref count_before count_now index cid migrations=''
  local -a ordered=() recreated=() restored=() untouched=() broken=() none=() uncovered=() removed=()
  local -A created=() tag_failed=()

  section "ROLLING BACK: the deployment failed. Putting the previous images back..."

  # file-service first: other services call its scan route.
  for service in ${PLAN_SERVICES[@]+"${PLAN_SERVICES[@]}"}; do
    if [ "$service" = "$FILE_SERVICE" ]; then
      ordered=("$service" ${ordered[@]+"${ordered[@]}"})
    else
      ordered+=("$service")
    fi
  done

  # Read the new containers' logs BEFORE they are replaced.
  for service in ${ordered[@]+"${ordered[@]}"}; do
    created[$service]="$(containers_created_since_snapshot "$service")"
    # shellcheck disable=SC2086
    migrations="$migrations$(applied_migrations "$service" ${created[$service]})"$'\n'
  done
  migrations="$(printf '%s' "$migrations" | grep . | sort -u)"

  # 1. Every rebuilt tag back on the previous image, replaced or not, so that no
  #    later recreate can start the broken one.
  local previous_compose="$TMP_DIR/compose.rollback.yml"
  local previous_images="$TMP_DIR/images.rollback"
  : >"$previous_images"
  if [ -n "$old_sha" ] && git show "$old_sha:$SVC_COMPOSE_REL" >"$previous_compose" 2>/dev/null; then
    parse_compose_images "$previous_compose" >"$previous_images"
  else
    previous_compose=''
  fi
  for service in ${ordered[@]+"${ordered[@]}"}; do
    [ -n "${ROLLBACK_IMAGE[$service]:-}" ] || continue
    ref="$(service_image_ref "$IMAGES_FILE" "$service")"
    docker tag "${ROLLBACK_IMAGE[$service]}" "$ref" 200>&- || tag_failed[$service]=1
    if [ -n "$previous_compose" ]; then
      old_ref="$(service_image_ref "$previous_images" "$service")"
      if [ "$old_ref" != "$ref" ]; then
        docker tag "${ROLLBACK_IMAGE[$service]}" "$old_ref" 200>&- || tag_failed[$service]=1
      fi
    fi
  done

  # 2. Recreate what this deployment replaced, from the previous compose file.
  # Without its `extends: node-runtime`: that only carries a build argument, nothing is built here, and the
  # checked-out commit may predate docker/node-runtime.yml, which would make every compose call below fail.
  if [ -n "$previous_compose" ] &&
    sed '/^    extends:$/,/^      service: node-runtime$/d' "$previous_compose" >"$PROJECT_ROOT/$ROLLBACK_COMPOSE_REL"; then
    for index in "${!COMPOSE_ARGS[@]}"; do
      if [ "${COMPOSE_ARGS[$index]}" = "$PROJECT_ROOT/$SVC_COMPOSE_REL" ]; then
        COMPOSE_ARGS[index]="$PROJECT_ROOT/$ROLLBACK_COMPOSE_REL"
      fi
    done
  fi

  for service in ${ordered[@]+"${ordered[@]}"}; do
    # A service that is NEW in this release has no definition in the previous compose file, so `up` cannot recreate
    # it (it errors, and used to be reported as a failed rollback while the new container ran on next to the old
    # images). The way back for it is to remove the containers THIS release created; never one it did not create.
    if [ -n "$previous_compose" ] && ! compose_defines_service "$previous_compose" "$service"; then
      # shellcheck disable=SC2086
      for cid in ${created[$service]}; do
        remove_replica "$cid"
      done
      removed+=("$service")
      continue
    fi
    if [ -z "${ROLLBACK_IMAGE[$service]:-}" ]; then
      none+=("$service")
      continue
    fi
    if [ -n "${tag_failed[$service]:-}" ]; then
      broken+=("$service")
      continue
    fi
    count_before="$(printf '%s' "${ROLLBACK_CONTAINERS[$service]:-}" | wc -w | tr -d '[:space:]')"
    count_now="$(service_all_container_ids "$service" | grep -c .)"
    if [ -z "${created[$service]}" ] && [ "$count_now" -ge "$count_before" ]; then
      untouched+=("$service")
      continue
    fi
    set_deployment_phase "deploying" "$service"
    if [ "$count_before" -gt 1 ] || [ "$count_now" -gt 1 ]; then
      # shellcheck disable=SC2086
      if rollback_replicas "$service" ${created[$service]}; then
        recreated+=("$service")
      else
        broken+=("$service")
      fi
    elif compose up -d --no-deps --no-build --force-recreate "$service"; then
      recreated+=("$service")
    else
      broken+=("$service")
    fi
  done

  # 3. Prove it.
  for service in ${recreated[@]+"${recreated[@]}"}; do
    set_deployment_phase "verifying" "$service"
    if wait_for_service_health "$service"; then
      restored+=("$service")
    else
      broken+=("$service")
    fi
  done
  for service in ${broken[@]+"${broken[@]}"}; do
    dump_diagnostics "$service"
  done

  rm -f "${PROJECT_ROOT:?}/${ROLLBACK_COMPOSE_REL:?}"

  section "Rollback summary:"
  if [ "${#restored[@]}" -gt 0 ]; then
    log "  Rolled back to the previous image and healthy: ${restored[*]}"
  fi
  if [ "${#removed[@]}" -gt 0 ]; then
    log "  New in this release (not in the previous compose file); the containers it created were removed: ${removed[*]}"
  fi
  if [ "${#untouched[@]}" -gt 0 ]; then
    log "  Container never replaced; image tag put back on the previous image: ${untouched[*]}"
  fi
  if [ "${#broken[@]}" -gt 0 ]; then
    err "  ROLLBACK FAILED, these need a person NOW: ${broken[*]}"
  fi
  if [ "${#none[@]}" -gt 0 ]; then
    err "  NO PREVIOUS IMAGE (nothing to roll back to): ${none[*]}"
    err "  Whatever this deployment started for them is still running."
  fi
  uncovered=(${PLAN_IMAGE_SERVICES[@]+"${PLAN_IMAGE_SERVICES[@]}"})
  [ "$PLAN_CLAMAV" = "1" ] && uncovered+=("$CLAMAV_SERVICE")
  [ "$PLAN_NGINX_RELOAD" = "1" ] && uncovered+=("nginx-configuration")
  if [ "${#uncovered[@]}" -gt 0 ]; then
    err "  Not covered by rollback (no image built by this deployment): ${uncovered[*]}"
  fi
  report_migrations "$migrations"
  err "  The deployment still FAILED. Recorded deployed SHA is unchanged: ${old_sha:-<none>}"

  DEPLOYMENT_PHASE="$failed_phase"
  DEPLOYMENT_CURRENT_SERVICE="$failed_service"
}

# Recreates file-service's scanner ALONE and waits for it, BEFORE anything else is brought up (file-service included).
#
# `--force-recreate` because an edit of clamd.conf alone changes no compose line (the mount is a directory and the
# container copies the file at start), so a plain `up` would do nothing. `--no-deps` and the one literal service name:
# no database can be created, recreated or stopped here. The signatures live on the clamav-data volume, so a recreated
# clamd reloads them from disk; scans retry meanwhile and then fail closed (runbook-clamav-unreachable). The wait is the
# deployer's own bounded health wait (CLAW_DEPLOY_HEALTH_TIMEOUT, a crash loop fails fast). Failure dies with nothing
# else touched and the recorded SHA unchanged, so the next deployment of the same commit tries again.
ensure_clamav_current() {
  [ "$PLAN_CLAMAV" = "1" ] || return 0
  if [ "$SKIP_SCANNER" = "1" ]; then
    : >"$CLAMAV_PENDING_FILE"
    err "WARNING: CLAW_DEPLOY_SKIP_SCANNER=1: $CLAMAV_SERVICE is NOT recreated. $CLAMAV_PENDING_FILE is kept, so the next deployment without the override recreates it. Check uploads: docs/11-runbooks/runbook-clamav-unreachable.md."
    PLAN_CLAMAV=0
    return 0
  fi
  local blocked="$CLAMAV_PENDING_FILE blocks every later deployment, an unrelated hotfix too: each one recreates $CLAMAV_SERVICE first and stops here if it is not healthy. To deploy without the scanner step: CLAW_DEPLOY_SKIP_SCANNER=1 (the marker is kept)."

  section "file-service's scanner first ($CLAMAV_SERVICE: its compose block or $CLAMAV_CONFIG_DIR changed, or an earlier recreate did not finish):"
  set_deployment_phase "deploying" "$CLAMAV_SERVICE"
  : >"$CLAMAV_PENDING_FILE"
  if ! compose up -d --no-deps --no-build --force-recreate "$CLAMAV_SERVICE"; then
    err ""
    dump_diagnostics "$CLAMAV_SERVICE"
    die "docker compose up failed for file-service's scanner ($CLAMAV_SERVICE). Nothing else was recreated; the recorded deployed SHA is unchanged. Uploads are refused without a healthy scanner (docs/11-runbooks/runbook-clamav-unreachable.md). $blocked"
  fi
  set_deployment_phase "verifying" "$CLAMAV_SERVICE"
  if ! wait_for_service_health "$CLAMAV_SERVICE"; then
    err ""
    dump_diagnostics "$CLAMAV_SERVICE"
    die "file-service's scanner ($CLAMAV_SERVICE) did not become healthy within ${HEALTH_TIMEOUT_SECONDS}s. Nothing else was recreated; the recorded deployed SHA is unchanged. Uploads are refused without a healthy scanner (docs/11-runbooks/runbook-clamav-unreachable.md). $blocked"
  fi
  rm -f "$CLAMAV_PENDING_FILE"
}

# Brings the Highlight upload scanner up and waits for it BEFORE any application container is recreated.
#
# `compose up --no-deps` never waits for a depends_on, and image-only services are created after the application
# containers, so on the release that first declares the scanner the worker used to start with none (an upload then
# waits, retries and is refused, never accepted unscanned, but the user sees a stuck check) and a scanner that failed
# to start was noticed only at the very end. Two cases need it:
#   * the scanner is in the plan (its config directory or the compose file changed): force-recreate it, as every
#     image-only container is (a bind-mounted directory keeps its old inode across a restart);
#   * the worker is in the plan and the scanner is declared but not in the plan: make sure it exists and runs
#     (`--no-recreate` creates a missing or stopped one and leaves a running one alone).
# The wait is the deployer's own bounded health wait (CLAW_DEPLOY_HEALTH_TIMEOUT, a crash loop fails fast; the
# scanner's 180 s start period is inside it). Its signatures live on a named volume, so a recreate reloads them from
# disk in about a minute and downloads nothing. Failure dies before the first application container is touched; the
# recorded SHA is unchanged, so the next deployment of the same commit tries again.
ensure_highlight_scanner() {
  local svc scanner_planned=0 worker_planned=0 mode
  OTHER_IMAGE_SERVICES=()
  for svc in "${PLAN_IMAGE_SERVICES[@]}"; do
    if [ "$svc" = "$HIGHLIGHT_SCANNER_SERVICE" ]; then
      scanner_planned=1
    else
      OTHER_IMAGE_SERVICES+=("$svc")
    fi
  done
  for svc in "${PLAN_SERVICES[@]}"; do
    [ "$svc" = "$HIGHLIGHT_WORKER_SERVICE" ] && worker_planned=1
  done

  if [ "$scanner_planned" = "1" ]; then
    mode="--force-recreate"
  elif [ "$worker_planned" = "1" ] && grep -qx "$HIGHLIGHT_SCANNER_SERVICE" "$TMP_DIR/image-only" 2>/dev/null; then
    mode="--no-recreate"
  else
    return 0
  fi

  if [ "$SKIP_SCANNER" = "1" ]; then
    if [ "$scanner_planned" = "1" ]; then
      : >"$HIGHLIGHT_PENDING_FILE"
    fi
    err "WARNING: CLAW_DEPLOY_SKIP_SCANNER=1: $HIGHLIGHT_SCANNER_SERVICE is NOT recreated, ensured or waited for. A pending $HIGHLIGHT_PENDING_FILE is kept. Check uploads: docs/11-runbooks/runbook-highlight-worker.md, 'Scanner symptoms'."
    # Neither the final health wait nor the history may count a scanner this deployment did not touch.
    PLAN_IMAGE_SERVICES=(${OTHER_IMAGE_SERVICES[@]+"${OTHER_IMAGE_SERVICES[@]}"})
    return 0
  fi

  local blocked="To deploy without the scanner step: CLAW_DEPLOY_SKIP_SCANNER=1."
  if [ "$scanner_planned" = "1" ]; then
    : >"$HIGHLIGHT_PENDING_FILE"
    blocked="$HIGHLIGHT_PENDING_FILE blocks every later deployment, an unrelated hotfix too: each one recreates $HIGHLIGHT_SCANNER_SERVICE first and stops here if it is not healthy. $blocked (the marker is kept)"
  fi

  section "Upload scanner first ($HIGHLIGHT_SCANNER_SERVICE, before the application containers):"
  set_deployment_phase "deploying" "$HIGHLIGHT_SCANNER_SERVICE"
  if ! compose up -d --no-deps --no-build "$mode" "$HIGHLIGHT_SCANNER_SERVICE"; then
    err ""
    dump_diagnostics "$HIGHLIGHT_SCANNER_SERVICE"
    die "docker compose up failed for the upload scanner ($HIGHLIGHT_SCANNER_SERVICE). No application container was recreated; the recorded deployed SHA is unchanged. $blocked"
  fi
  set_deployment_phase "verifying" "$HIGHLIGHT_SCANNER_SERVICE"
  if ! wait_for_service_health "$HIGHLIGHT_SCANNER_SERVICE"; then
    err ""
    dump_diagnostics "$HIGHLIGHT_SCANNER_SERVICE"
    die "the upload scanner ($HIGHLIGHT_SCANNER_SERVICE) did not become healthy within ${HEALTH_TIMEOUT_SECONDS}s. No application container was recreated; the recorded deployed SHA is unchanged (docs/11-runbooks/runbook-highlight-worker.md, 'Scanner symptoms'). $blocked"
  fi
  if [ "$scanner_planned" = "1" ]; then
    rm -f "$HIGHLIGHT_PENDING_FILE"
  fi
}

# Recreates the file conversion worker ALONE and waits for it BEFORE file-service, its only caller, is recreated.
#
# This is the first container move of a release that adds the worker, and so also the moment compose creates the new
# network the two share. A network or a worker that cannot start therefore fails the deployment here, with every
# application container still running as it was; the recorded SHA is unchanged. The worker has no replicas and no
# state, so a plain recreate is safe. Only when the worker is in the plan; nothing changes otherwise.
ensure_convert_worker_first() {
  local svc planned=0
  CONVERT_WORKER_RECREATED=0
  for svc in "${PLAN_SERVICES[@]}"; do
    [ "$svc" = "$CONVERT_WORKER_SERVICE" ] && planned=1
  done
  [ "$planned" = "1" ] || return 0

  section "conversion worker first (alone, before file-service, its only caller):"
  set_deployment_phase "deploying" "$CONVERT_WORKER_SERVICE"
  if ! compose up -d --no-deps --no-build "$CONVERT_WORKER_SERVICE"; then
    err ""
    dump_diagnostics "$CONVERT_WORKER_SERVICE"
    die "docker compose up failed for $CONVERT_WORKER_SERVICE. file-service was not recreated; the recorded deployed SHA is unchanged."
  fi
  CONVERT_WORKER_RECREATED=1
  set_deployment_phase "verifying" "$CONVERT_WORKER_SERVICE"
  if ! wait_for_service_health "$CONVERT_WORKER_SERVICE"; then
    err ""
    dump_diagnostics "$CONVERT_WORKER_SERVICE"
    die "$CONVERT_WORKER_SERVICE did not become healthy within ${HEALTH_TIMEOUT_SECONDS}s. file-service was not recreated; the recorded deployed SHA is unchanged (docs/04-backend/service-guide-convert-worker.md, 'Rollout order')."
  fi
}

# Recreates file-service ALONE and waits for it BEFORE any other application container is recreated.
#
# live-service, plugin-service and workspace-service call file-service's scan route for every byte (Highlight chunks,
# segments, recordings and uploads, plugin imports, drive uploads) and answer 503 while it is refused or missing. They
# are single-replica services recreated together in ONE `compose up --no-deps`, which never waits for a depends_on, and
# file-service refuses to boot in production with CLAMAV_ENABLED=false: without this step a file-service that failed to
# boot was noticed only at the final health wait, with every caller already recreated. Now the failure dies here with
# no caller touched; the recorded SHA is unchanged, so the next deployment of the same commit tries again.
# Only when file-service is in the plan; nothing changes otherwise. A replicated file-service (none in production)
# keeps the rolling replace, because a plain `up` would recreate every replica together. The wait is the deployer's
# own bounded health wait (CLAW_DEPLOY_HEALTH_TIMEOUT, a crash loop fails fast), no loop of its own.
ensure_file_service_first() {
  local svc planned=0
  FILE_SERVICE_RECREATED=0
  for svc in "${PLAN_SERVICES[@]}"; do
    [ "$svc" = "$FILE_SERVICE" ] && planned=1
  done
  [ "$planned" = "1" ] || return 0
  if [ "$(service_container_ids "$FILE_SERVICE" | grep -c . || true)" -gt 1 ]; then
    return 0
  fi

  section "file-service first (alone, before the services that call its scan route):"
  set_deployment_phase "deploying" "$FILE_SERVICE"
  if ! compose up -d --no-deps --no-build "$FILE_SERVICE"; then
    err ""
    dump_diagnostics "$FILE_SERVICE"
    die "docker compose up failed for $FILE_SERVICE. No caller was recreated; the recorded deployed SHA is unchanged."
  fi
  FILE_SERVICE_RECREATED=1
  set_deployment_phase "verifying" "$FILE_SERVICE"
  if ! wait_for_service_health "$FILE_SERVICE"; then
    err ""
    dump_diagnostics "$FILE_SERVICE"
    die "$FILE_SERVICE did not become healthy within ${HEALTH_TIMEOUT_SECONDS}s. No caller was recreated (live-service, plugin-service and workspace-service still run their previous containers); the recorded deployed SHA is unchanged (docs/11-runbooks/runbook-highlight-worker.md, 'Rollout order')."
  fi
}

# Warns, never fails, when the upload scanner's signatures are older than two days. Nothing else alerts on it: the status
# page and claw_service_up know only file-service's clamd, and Prometheus has no rules. The scanner updates its
# signatures itself (freshclam, several times a day, onto a named volume), and an upload is still scanned against the
# old ones, so a stale database is a risk to look at, not a reason to undo a release that is otherwise healthy.
warn_stale_scanner_signatures() {
  local scanner_cid fresh svc relevant=0
  # Only a release that carries the scanner or the worker that depends on it.
  for svc in ${PLAN_SERVICES[@]+"${PLAN_SERVICES[@]}"} ${PLAN_IMAGE_SERVICES[@]+"${PLAN_IMAGE_SERVICES[@]}"}; do
    if [ "$svc" = "$HIGHLIGHT_SCANNER_SERVICE" ] || [ "$svc" = "$HIGHLIGHT_WORKER_SERVICE" ]; then
      relevant=1
    fi
  done
  [ "$relevant" = "1" ] || return 0
  scanner_cid="$(service_container_ids "$HIGHLIGHT_SCANNER_SERVICE" | head -n 1)"
  [ -n "$scanner_cid" ] || return 0
  fresh="$(docker exec "$scanner_cid" find /var/lib/clamav -maxdepth 1 -name 'daily.c*' -mtime -2 -print -quit 2>/dev/null 200>&- || true)"
  if [ -z "$fresh" ]; then
    err "WARNING: the upload scanner's signatures are older than 2 days (no daily.c* file in /var/lib/clamav was updated). Uploads are still scanned, against old signatures. See docs/11-runbooks/runbook-highlight-worker.md, 'Scanner symptoms'."
  fi
  return 0
}

# nginx's configuration arrives through SINGLE-FILE bind mounts, and a file bind
# mount binds the INODE, not the path. `git pull` does not edit these files in
# place — it writes a replacement and renames it over the original, which is a
# new inode. The running container stays attached to the old, now-unlinked one,
# so the new configuration is NOT visible inside the container and `nginx -s
# reload` faithfully reloads the previous content while reporting success.
#
# That is not hypothetical: production served an Aug 7 locations.conf for nearly
# three weeks while every deployment reported a healthy reload, and /api/v1/feedback
# 404'd because the route existed only in the host's copy of the file.
#
# So the reload is now evidence-based: compare what the container can actually
# see against the host, take the cheap zero-downtime reload when they match, and
# recreate the container when they do not. Recreating blips TLS termination for a
# moment, which is strictly better than serving a stale configuration silently.
NGINX_CONFIG_MOUNTS="/etc/nginx/nginx.conf:infra/nginx/nginx.conf /etc/nginx/claw/locations.conf:infra/nginx/locations.conf"

# 0 when every mounted config file inside the container matches the host copy.
nginx_sees_current_config() {
  local cid="$1" pair container_path host_path host_sum container_sum
  for pair in $NGINX_CONFIG_MOUNTS; do
    container_path="${pair%%:*}"
    host_path="${pair#*:}"
    [ -f "$host_path" ] || continue
    host_sum="$(sha256sum "$host_path" 2>/dev/null | awk '{print $1}')"
    container_sum="$(docker exec "$cid" sha256sum "$container_path" 2>/dev/null | awk '{print $1}')"
    if [ -z "$container_sum" ] || [ "$host_sum" != "$container_sum" ]; then
      log "nginx cannot see the current $host_path (stale bind mount)."
      return 1
    fi
  done
  return 0
}

reload_nginx() {
  section "Reloading nginx configuration..."
  local cid
  cid="$(compose ps -q nginx 2>/dev/null | head -1 || true)"
  if [ -z "$cid" ]; then
    log "nginx is not running — starting it."
    compose up -d --no-deps --no-build nginx || die "could not start nginx"
    return 0
  fi

  if ! nginx_sees_current_config "$cid"; then
    log "Recreating nginx so the bind mounts re-resolve to the current files."
    compose up -d --no-deps --no-build --force-recreate nginx ||
      die "could not recreate nginx"
    cid="$(compose ps -q nginx 2>/dev/null | head -1 || true)"
    [ -n "$cid" ] || die "nginx did not come back after recreation"
    if ! nginx_sees_current_config "$cid"; then
      die "nginx still cannot see the current configuration after recreation"
    fi
    if ! docker exec "$cid" nginx -t; then
      die "the new nginx configuration is invalid"
    fi
    log "nginx recreated with the current configuration."
    return 0
  fi

  if ! docker exec "$cid" nginx -t; then
    die "the new nginx configuration is invalid — the running configuration was left in place"
  fi
  docker exec "$cid" nginx -s reload || die "nginx reload failed"
  log "nginx configuration reloaded."
}

# Written ONLY after every affected service reports healthy. Atomic rename, so a
# crash mid-write can never leave a truncated SHA behind.
record_deployment() {
  local sha="$1"
  local services="${2:-(none)}"
  mkdir -p "$STATE_DIR"
  printf '%s\n' "$sha" >"$STATE_FILE.tmp"
  mv -f "$STATE_FILE.tmp" "$STATE_FILE"
  printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$sha" "$services" >>"$HISTORY_FILE"
  record_completed_deployment_status
}

# Docker Compose builds can create hundreds of gigabytes of short-lived
# BuildKit layers during a multi-service release. Keep a useful warm cache for
# the next deployment without allowing those rebuildable layers to consume the
# host disk. It runs before every build (a no-op while the cache is under the
# bound) and inside cleanup_docker_disk after the deployment's result is known.
# It excludes every persistent Docker resource. It is best-effort: a cleanup
# failure is loud but never changes the deployment's outcome, and it is bounded
# so a wedged prune cannot hold the deploy lock.
#
# Which flag bounds the cache matters. `--keep-storage` is deprecated in current
# BuildKit/buildx (hidden from `--help`), whose own flags are `--reserved-space`
# (a floor the cache may always keep), `--max-used-space` (the ceiling) and
# `--min-free-space`. 101 GB of cache survived a 20 GB `--keep-storage` on
# 2026-12-14, most likely because the old flag no longer acts as a ceiling and
# because 265 dangling images pinned cache records (hence the image prune runs
# first). `--max-used-space` is the ceiling. The CLI's own help says whether it
# is there; an older CLI without it keeps the old flag.
cleanup_build_cache() {
  section "Cleaning Docker build cache..."
  local help bound_flag="--keep-storage"
  help="$(docker builder prune --help 2>&1 200>&- || true)"
  case "$help" in
    *--max-used-space*) bound_flag="--max-used-space" ;;
  esac
  if run_cleanup_step "Docker build cache cleanup" \
    timeout --kill-after=30 "$BUILD_CACHE_PRUNE_TIMEOUT_SECONDS" \
    docker builder prune --all --force "$bound_flag" "$BUILD_CACHE_BOUND" 200>&-; then
    log "Docker build cache is bounded to ${BUILD_CACHE_BOUND/GB/ GB} ($bound_flag)."
  else
    err "WARNING: Docker build cache cleanup failed; the deployment outcome is unchanged."
  fi
  return 0
}

# Runs one cleanup command with its output held back, and says it is still
# working every CLEANUP_HEARTBEAT_SECONDS: a prune of hundreds of gigabytes is
# silent for minutes, and a silent SSH channel is what a stateful firewall drops.
# Only the "reclaimed" line is shown on success; the last lines on failure. The
# caller closes fd 200 (the deploy lock) on the call, so nothing here inherits it.
# Foreground polling, no helper process: nothing can outlive this function.
run_cleanup_step() {
  local label="$1" out pid status=0 beat
  shift
  out="$(mktemp "${TMPDIR:-/tmp}/claw-docker-cleanup.XXXXXXXX")" || return 1
  CLEANUP_OUT="$out"
  "$@" >"$out" 2>&1 &
  pid=$!
  CLEANUP_PID="$pid"
  beat=$SECONDS
  while kill -0 "$pid" 2>/dev/null; do
    sleep 0.2
    if [ $((SECONDS - beat)) -ge "$CLEANUP_HEARTBEAT_SECONDS" ]; then
      log "  $label is still running..."
      beat=$SECONDS
    fi
  done
  wait "$pid" || status=$?
  CLEANUP_PID=""
  if [ "$status" -eq 0 ]; then
    grep -i 'reclaimed' "$out" | sed 's/^/  /' || true
  else
    tail -n 3 "$out" | sed 's/^/  /' >&2 || true
  fi
  rm -f "$out"
  CLEANUP_OUT=""
  return "$status"
}

# Dangling (untagged) images only (an unused digest-pinned one may count, see
# "Docker disk clean-up" at the top): what every rebuild leaves behind when its
# :latest tag moves on. Never `-a`: that would remove every image no container
# uses at this moment, including the :claw-rollback ones and any image a
# scheduled job runs. Docker keeps a dangling image that any container, running
# or stopped, still uses.
cleanup_dangling_images() {
  section "Removing dangling Docker images..."
  if run_cleanup_step "Dangling image removal" \
    timeout --kill-after=30 "$IMAGE_PRUNE_TIMEOUT_SECONDS" \
    docker image prune -f 200>&-; then
    log "Dangling Docker images removed; tagged images, containers, networks and volumes were not touched."
  else
    err "WARNING: dangling Docker image cleanup failed; the deployment outcome is unchanged."
  fi
  return 0
}

# One line: how full Docker's disk is after the clean-up, and a WARNING above the
# owner's 20% target. Docker's root dir is not readable by the deploy user on most
# hosts, so the checkout's own filesystem is the fallback (one disk on production).
report_docker_disk_use() {
  local root path usage='' percent free_gb
  # Bounded: a wedged dockerd must not hang here while the deploy lock is held.
  root="$(timeout --kill-after=5 "$DOCKER_INFO_TIMEOUT_SECONDS" docker info --format '{{.DockerRootDir}}' 2>/dev/null 200>&- || true)"
  for path in "$root" "$PROJECT_ROOT"; do
    [ -n "$path" ] || continue
    usage="$(df -Pk "$path" 2>/dev/null | awk 'NR == 2 { gsub(/%/, "", $5); printf "%d %d", $5, $4 / 1048576 }' || true)"
    if [ -n "$usage" ]; then
      break
    fi
  done
  if [ -z "$usage" ]; then
    err "WARNING: could not read the disk use of Docker's storage."
    return 0
  fi
  percent="${usage%% *}"
  free_gb="${usage##* }"
  log "Docker disk after clean-up: ${percent}% used, ${free_gb} GB free (target 10-20% used)."
  if [ "$percent" -gt "$DOCKER_DISK_WARN_PERCENT" ]; then
    err "WARNING: disk use is ${percent}%, above the ${DOCKER_DISK_WARN_PERCENT}% target. The automatic clean-up has run; see docs/11-runbooks/runbook-production-disk-cleanup.md."
  fi
  return 0
}

# After every deployment that started a build, once its result is known and any
# rollback is done. Images first: they pin build-cache records, so the cache
# bound cannot evict them while the images exist.
cleanup_docker_disk() {
  DOCKER_CLEANUP_DONE=1
  cleanup_dangling_images || true
  cleanup_build_cache || true
  report_docker_disk_use || true
  return 0
}

# =============================================================================
# Release backups
# =============================================================================
# The root package.json version of a commit; empty when it cannot be read.
release_version_of() {
  git show "$1:package.json" 2>/dev/null |
    sed -nE 's/.*"version"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' | head -n 1 || true
}

# A release is anything that moves the deployed commit or recreates a container.
release_changes_production() {
  [ "$DEPLOYMENT_PREVIOUS_SHA" != "$DEPLOYMENT_TARGET_SHA" ] ||
    [ "$((${#PLAN_SERVICES[@]} + ${#PLAN_IMAGE_SERVICES[@]}))" -gt 0 ] ||
    [ "$PLAN_CLAMAV" = "1" ]
}

# False, with the reason said out loud, when no backup is going to be taken. A
# line that starts with ::warning is an annotation on the GitHub run: a release
# without its backup must not look like any other green one.
release_backup_wanted() {
  local kind="$1"
  if [ "$SKIP_BACKUP" = "1" ]; then
    err "WARNING: CLAW_DEPLOY_SKIP_BACKUP=1: NO $kind backup is taken."
    log "::warning title=No release backup::CLAW_DEPLOY_SKIP_BACKUP=1: no $kind backup was taken."
    return 1
  fi
  if [ ! -d "$BACKUP_CONF_DIR" ]; then
    err "WARNING: the backup tool is not installed on this host (no $BACKUP_CONF_DIR): NO $kind backup is taken. Install: docs/11-runbooks/runbook-backups.md."
    log "::warning title=No release backup::The backup tool is not installed: no $kind backup was taken."
    return 1
  fi
}

# Runs one release backup, bounded, with its output passed through and a line
# every BACKUP_HEARTBEAT_SECONDS so the SSH channel is never silent. Returns the
# tool's status (124 timed out, 75 the nightly run held the lock too long).
# Its settings and keys are root-only, so a deploy user that is not root needs
# passwordless sudo; without it the backup fails like any other.
run_release_backup() {
  local kind="$1" release="$2" status=0 beat started script="$PROJECT_ROOT/$BACKUP_SCRIPT_REL"
  local -a command=(timeout --kill-after=30 "$((BACKUP_TIMEOUT_SECONDS + BACKUP_KILL_GRACE_SECONDS))")
  if [ ! -f "$script" ]; then
    err "  $BACKUP_SCRIPT_REL is missing from the checkout."
    return 1
  fi
  if [ ! -r "$BACKUP_CONF_DIR" ]; then
    command+=(sudo -n)
  fi
  command+=(bash "$script" --kind "$kind" --timeout "$BACKUP_TIMEOUT_SECONDS"
    --lock-wait "$BACKUP_LOCK_WAIT_MINUTES")
  if [ -n "$release" ]; then
    command+=(--release "$release")
  fi
  "${command[@]}" 200>&- &
  BACKUP_PID=$!
  started=$SECONDS
  beat=$SECONDS
  while kill -0 "$BACKUP_PID" 2>/dev/null; do
    sleep 0.2
    if [ $((SECONDS - beat)) -ge "$BACKUP_HEARTBEAT_SECONDS" ]; then
      log "  The $kind backup is still running ($((SECONDS - started))s of at most ${BACKUP_TIMEOUT_SECONDS}s)..."
      beat=$SECONDS
    fi
  done
  wait "$BACKUP_PID" || status=$?
  BACKUP_PID=""
  return "$status"
}

# Tells the security watchdog that the container changes about to happen are this
# deployment (ADR-336). Best effort: it never fails or delays a deployment.
announce_own_work() {
  local script="$PROJECT_ROOT/scripts/watchdog/announce-own-work.sh"
  [ -f "$script" ] || return 0
  bash "$script" container,database 30 200>&- || true
}

# Before ANY container is recreated, so before any migration can run. A failure
# ends the deployment (see "Release backups" at the top).
backup_before_release() {
  local old_sha="$1" release status=0
  release_changes_production || return 0
  release_backup_wanted pre-release || return 0
  # Passed explicitly: the checkout already holds the NEW commit's package.json.
  # 0.0.0 stands for "no previous release is known".
  release="0.0.0"
  if [ -n "$old_sha" ]; then
    release="$(release_version_of "$old_sha")"
    release="${release:-0.0.0}"
  fi
  section "Backing up before the release (release $release)..."
  run_release_backup pre-release "$release" || status=$?
  if [ "$status" -ne 0 ]; then
    die "the pre-release backup failed (exit $status), and no release goes ahead without it. No container was recreated. Fix the backup (docs/11-runbooks/runbook-backups.md) and deploy again, or, only in an emergency, run with CLAW_DEPLOY_SKIP_BACKUP=1."
  fi
  log "Pre-release backup of $release done."
}

# After the healthy, recorded rollout. Never changes the deployment's outcome.
backup_after_release() {
  local status=0
  release_changes_production || return 0
  release_backup_wanted post-release || return 0
  section "Backing up the new release (${DEPLOYMENT_VERSION:-unknown version})..."
  run_release_backup post-release "$DEPLOYMENT_VERSION" || status=$?
  if [ "$status" -ne 0 ]; then
    err "WARNING: the post-release backup failed (exit $status); the deployment is unaffected. Run it by hand: docs/11-runbooks/runbook-backups.md."
    log "::warning title=Post-release backup failed::The new release is live but has no backup (exit $status). Run it by hand on the server."
  else
    log "Post-release backup done."
  fi
  return 0
}

# =============================================================================
# Release-version filter (ADR-123)
# =============================================================================
# The first interpreter that can actually run Python. `command -v` alone is not
# enough: Windows ships a python3 alias that only opens the Store.
resolve_python() {
  local candidate
  for candidate in python3 python; do
    if command -v "$candidate" >/dev/null 2>&1 &&
      "$candidate" -c 'import json, sys' >/dev/null 2>&1; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  return 1
}

is_version_baked_manifest() {
  local candidate
  for candidate in "${VERSION_BAKED_MANIFESTS[@]}"; do
    [ "$1" = "$candidate" ] && return 0
  done
  return 1
}

# Exit 0 only when two copies of one manifest differ in nothing but release
# versions: the document's own "version", every workspace entry's "version" in
# a lockfile (the "" root and each apps/* or packages/* key), and an EXACT
# semver pin on an internal @claw/* dependency — which tools/release/version.mjs
# rewrites together with the version. A `*` pin changing to a number, or any
# third-party dependency moving, is a real change. Exit 1 = real change, 2 =
# unreadable input (the caller treats both as a change).
manifest_differs_only_in_versions() {
  local python_bin="$1" before="$2" after="$3"
  "$python_bin" - "$before" "$after" <<'PY'
import json
import re
import sys

EXACT_PIN = re.compile(r'^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]*)?$')
DEPENDENCY_MAPS = ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies')


def mask_internal_pins(entry):
    for field in DEPENDENCY_MAPS:
        deps = entry.get(field)
        if not isinstance(deps, dict):
            continue
        for name, spec in list(deps.items()):
            if name.startswith('@claw/') and isinstance(spec, str) and EXACT_PIN.match(spec):
                deps[name] = '<release>'


def normalise(document):
    if not isinstance(document, dict):
        return document
    document.pop('version', None)
    mask_internal_pins(document)
    packages = document.get('packages')
    if 'lockfileVersion' in document and isinstance(packages, dict):
        for key, entry in packages.items():
            if isinstance(entry, dict) and not key.startswith('node_modules') and '/node_modules/' not in key:
                entry.pop('version', None)
                mask_internal_pins(entry)
    return document


try:
    with open(sys.argv[1], encoding='utf-8') as before, open(sys.argv[2], encoding='utf-8') as after:
        same = normalise(json.load(before)) == normalise(json.load(after))
except Exception:
    sys.exit(2)
sys.exit(0 if same else 1)
PY
}

# Removes from CHANGED_FILES_FILE every manifest the release commit merely
# re-versioned, and lists them in VERSION_ONLY_FILES. Before 2026-09-25 each
# release bumped ~25 manifests, the root package.json counted as broad impact,
# and every release rebuilt all ~20 images on an 8-CPU host — 15 full rebuilds
# in one day, clamd OOM-killed, production unreachable.
drop_version_only_changes() {
  local old="$1" new="$2"
  local python_bin file
  local kept="$TMP_DIR/changed.kept"
  local before="$TMP_DIR/manifest.before"
  local after="$TMP_DIR/manifest.after"
  VERSION_ONLY_FILES=()
  if ! python_bin="$(resolve_python)"; then
    log "NOTE: python3 is unavailable; every changed manifest counts as a real change."
    return 0
  fi
  : >"$kept"
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    case "$file" in
      package.json | package-lock.json | */package.json | */package-lock.json)
        if ! is_version_baked_manifest "$file" &&
          git show "$old:$file" >"$before" 2>/dev/null &&
          git show "$new:$file" >"$after" 2>/dev/null &&
          manifest_differs_only_in_versions "$python_bin" "$before" "$after"; then
          VERSION_ONLY_FILES+=("$file")
          continue
        fi
        ;;
    esac
    printf '%s\n' "$file" >>"$kept"
  done <"$CHANGED_FILES_FILE"
  mv -f "$kept" "$CHANGED_FILES_FILE"
}

# =============================================================================
# Plan-only mode — no git, no docker. Used by the test suite and by an operator
# who wants to know what a commit would touch before deploying it.
# =============================================================================
run_plan_mode() {
  local changed_files_arg=""
  FIRST_DEPLOYMENT=0
  shift # --plan
  while [ $# -gt 0 ]; do
    case "$1" in
      --changed-files)
        changed_files_arg="${2:-}"
        shift 2
        ;;
      --first-deployment)
        FIRST_DEPLOYMENT=1
        shift
        ;;
      *) die "unknown --plan option: $1" ;;
    esac
  done

  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/claw-deploy-plan.XXXXXXXX")"
  CHANGED_FILES_FILE="$TMP_DIR/changed"
  if [ -n "$changed_files_arg" ]; then
    [ -f "$changed_files_arg" ] || die "changed-files list not found: $changed_files_arg"
    cat "$changed_files_arg" >"$CHANGED_FILES_FILE"
  else
    cat >"$CHANGED_FILES_FILE"
  fi

  COMPOSE_SNAPSHOT="$PROJECT_ROOT/$SVC_COMPOSE_REL"
  DEP_GRAPH_SNAPSHOT="$PROJECT_ROOT/$DEP_GRAPH_REL"
  [ -f "$COMPOSE_SNAPSHOT" ] || die "$COMPOSE_SNAPSHOT not found"
  resolve_local_ai
  resolve_active_profiles
  compute_plan

  log "local-ai: $LOCAL_AI"
  log "active compose profiles: ${ACTIVE_PROFILES:-none}"
  if [ -n "$PLAN_REASON" ]; then
    log "reason: $PLAN_REASON"
  fi
  log "services:"
  if [ "${#PLAN_SERVICES[@]}" -eq 0 ]; then
    log "  (none)"
  else
    printf '  %s\n' "${PLAN_SERVICES[@]}"
  fi
  if [ "${#PLAN_SHARED_IMAGES[@]}" -gt 0 ]; then
    log "builds:"
    printf '  %s\n' "${PLAN_BUILD_SERVICES[@]}"
    log "shared images:"
    printf '  %s\n' "${PLAN_SHARED_IMAGES[@]}"
  fi
  if [ "${#PLAN_IMAGE_SERVICES[@]}" -gt 0 ]; then
    log "image-only services (recreated, never built):"
    printf '  %s\n' "${PLAN_IMAGE_SERVICES[@]}"
  fi
  log "nginx-reload: $PLAN_NGINX_RELOAD"
  # A change of the clamav block in the databases file is only known at deploy time (it needs both commits).
  if [ "$PLAN_CLAMAV" = "1" ]; then
    log "scanner-recreate: $CLAMAV_SERVICE"
  fi
  if [ "${#PLAN_INFRA_MANUAL[@]}" -gt 0 ]; then
    log "infra-manual:"
    printf '  %s\n' "${PLAN_INFRA_MANUAL[@]}"
  fi
}

# ─── Automatic-deploy switch ─────────────────────────────────────────────────
# auth-service writes .deploy/automation.json when an admin pauses or resumes
# the automatic lane from the deployment page. Only an automatic rollout reads
# it; a manual dispatch is the operator overriding their own pause, so it never
# consults the file. Anything unreadable, absent or unrecognised means the lane
# is on — the shipped default, and the safe one: a pause must be an explicit,
# well-formed statement, never the result of a truncated or missing file.
automatic_deploy_paused() {
  [ -f "$AUTOMATION_FILE" ] || return 1
  grep -Eq '"enabled"[[:space:]]*:[[:space:]]*false' "$AUTOMATION_FILE" 2>/dev/null
}

assert_lane_allowed() {
  local trigger="${CLAW_DEPLOY_TRIGGER:-auto}"
  case "$trigger" in
    auto | manual) ;;
    *) die "CLAW_DEPLOY_TRIGGER must be 'auto' or 'manual', got '$trigger'" ;;
  esac
  if [ "$trigger" = "auto" ] && automatic_deploy_paused; then
    log "Automatic deployment is paused; skipping this rollout."
    log "Resume it from the admin deployment page, or deploy manually from there."
    exit 0
  fi
}

# =============================================================================
# Deployment
# =============================================================================
main() {
  case "${1:-}" in
    --help | -h | '')
      usage
      exit 0
      ;;
    --plan)
      run_plan_mode "$@"
      exit 0
      ;;
  esac

  if [ $# -gt 1 ]; then
    die "expected exactly one argument (the target commit SHA), got $#"
  fi

  case "$BUILD_PARALLEL_LIMIT" in
    1 | 2 | 3 | 4) ;;
    *) die "COMPOSE_PARALLEL_LIMIT must be an integer from 1 to 4" ;;
  esac

  case "$BUILD_TIMEOUT_SECONDS" in
    '' | *[!0-9]*) die "CLAW_DEPLOY_BUILD_TIMEOUT must be a whole number of seconds" ;;
  esac
  if [ "$BUILD_TIMEOUT_SECONDS" -lt 1 ]; then
    die "CLAW_DEPLOY_BUILD_TIMEOUT must be at least 1 second"
  fi

  case "$BUILD_STALL_SECONDS" in
    '' | *[!0-9]*) die "CLAW_DEPLOY_BUILD_STALL_SECONDS must be a whole number of seconds" ;;
  esac
  if [ "$BUILD_STALL_SECONDS" -lt 1 ]; then
    die "CLAW_DEPLOY_BUILD_STALL_SECONDS must be at least 1 second"
  fi
  case "$FRONTEND_BUILD_STALL_SECONDS" in
    '' | *[!0-9]* | 0) die "CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS must be a whole number of seconds, at least 1" ;;
  esac
  case "$MIN_BUILD_MEMORY_MB" in
    '' | *[!0-9]*) die "CLAW_DEPLOY_MIN_BUILD_MEMORY_MB must be a whole number of megabytes" ;;
  esac
  case "$BUILD_STALL_POLL_SECONDS" in
    '' | *[!0-9]*) die "CLAW_DEPLOY_BUILD_STALL_POLL must be a whole number of seconds" ;;
  esac
  if [ "$BUILD_STALL_POLL_SECONDS" -lt 1 ]; then
    die "CLAW_DEPLOY_BUILD_STALL_POLL must be at least 1 second"
  fi

  case "$BACKUP_TIMEOUT_SECONDS" in
    '' | *[!0-9]* | 0) die "CLAW_DEPLOY_BACKUP_TIMEOUT must be a whole number of seconds, at least 1" ;;
  esac

  local target_rev="$1"
  case "$target_rev" in
    *[!0-9a-fA-F]* | '') die "not a commit SHA: '$target_rev' (expected 7-40 hex characters)" ;;
  esac
  if [ "${#target_rev}" -lt 7 ] || [ "${#target_rev}" -gt 40 ]; then
    die "not a commit SHA: '$target_rev' (expected 7-40 hex characters)"
  fi
  target_rev="$(printf '%s' "$target_rev" | tr '[:upper:]' '[:lower:]')"

  # The lane gate first: a rollout the operator has paused should not start an
  # orphan guard, take the lock, or touch the checkout at all.
  assert_lane_allowed
  # Before the lock, not after: waiting for a lock held by a deployment whose
  # own session died is exactly the case this guards.
  start_orphan_guard
  preflight
  acquire_lock
  cd "$PROJECT_ROOT"

  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/claw-deploy.XXXXXXXX")"

  section "ClawAI Production Deployment"
  log ""
  log "Checkout:  $PROJECT_ROOT"
  # Networks and `up` behave differently between releases of both (memory/deployment-lessons.md): keep the versions.
  log "Docker:    engine $(docker version --format '{{.Server.Version}}' 2>/dev/null || printf unknown), compose $(docker compose version --short 2>/dev/null || printf unknown)"
  log "Requested: $target_rev"

  assert_clean_tree

  # ─── Fetch the exact commit ────────────────────────────────────────────────
  # Never `git pull`: a pull deploys whatever main happens to point at right
  # now, which is not necessarily the commit CI proved green.
  if ! git fetch --no-tags --quiet origin "$target_rev" 2>/dev/null; then
    git fetch --no-tags --prune --quiet origin || die "git fetch from origin failed"
  fi
  git cat-file -e "${target_rev}^{commit}" 2>/dev/null ||
    die "commit $target_rev does not exist on origin"

  local new_sha old_sha=''
  new_sha="$(git rev-parse "${target_rev}^{commit}")"

  # ─── Previous deployment ───────────────────────────────────────────────────
  FIRST_DEPLOYMENT=0
  if [ -f "$STATE_FILE" ]; then
    old_sha="$(tr -d '[:space:]' <"$STATE_FILE")"
  fi
  if [ -z "$old_sha" ]; then
    FIRST_DEPLOYMENT=1
  elif ! git cat-file -e "${old_sha}^{commit}" 2>/dev/null; then
    err "Recorded deployed SHA $old_sha is not a known commit (history rewritten?)."
    err "Falling back to a full application deployment."
    FIRST_DEPLOYMENT=1
    old_sha=''
  fi

  log "Previous:  ${old_sha:-<none — first automated deployment>}"
  log "Target:    $new_sha"

  DEPLOYMENT_TARGET_SHA="$new_sha"
  DEPLOYMENT_PREVIOUS_SHA="$old_sha"
  DEPLOYMENT_DEPLOYED_SHA="$old_sha"
  DEPLOYMENT_VERSION="$(release_version_of "$new_sha")"
  DEPLOYMENT_STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  DEPLOYMENT_STATUS_ACTIVE=1
  set_deployment_phase "preparing"

  # Ordering guard. A CI run that finishes late must not overwrite a newer
  # deployment with an older commit. Rollback stays possible, but only when an
  # operator asks for it explicitly.
  if [ -n "$old_sha" ] && [ "$old_sha" != "$new_sha" ] &&
    git merge-base --is-ancestor "$new_sha" "$old_sha" 2>/dev/null; then
    if [ "${CLAW_DEPLOY_ALLOW_ROLLBACK:-0}" != "1" ]; then
      die "$new_sha is an ancestor of the deployed commit $old_sha — deploying it would roll production BACKWARDS. Re-run with CLAW_DEPLOY_ALLOW_ROLLBACK=1 if that is intended."
    fi
    log ""
    log "ROLLBACK: the target is older than the deployed commit (CLAW_DEPLOY_ALLOW_ROLLBACK=1)."
    log "          Database migrations are NOT reversed — see docs/PRODUCTION_DEPLOYMENT.md."
  fi

  # ─── Changed files ─────────────────────────────────────────────────────────
  set_deployment_phase "planning"
  CHANGED_FILES_FILE="$TMP_DIR/changed"
  if [ "$FIRST_DEPLOYMENT" = "1" ]; then
    : >"$CHANGED_FILES_FILE"
  else
    # --no-renames so a moved file reports BOTH paths; a rename across a
    # workspace boundary has to mark the source service as well as the target.
    git diff --name-only --no-renames "$old_sha" "$new_sha" >"$CHANGED_FILES_FILE"
    drop_version_only_changes "$old_sha" "$new_sha"
  fi

  # ─── Affected services ─────────────────────────────────────────────────────
  # Read the compose file and dependency manifest AS OF THE TARGET COMMIT, so a
  # service this very commit introduces is deployable and one it removes is not
  # resurrected.
  COMPOSE_SNAPSHOT="$TMP_DIR/compose.yml"
  DEP_GRAPH_SNAPSHOT="$TMP_DIR/dep-graph.json"
  git show "$new_sha:$SVC_COMPOSE_REL" >"$COMPOSE_SNAPSHOT" ||
    die "the target commit has no $SVC_COMPOSE_REL"
  git show "$new_sha:$DEP_GRAPH_REL" >"$DEP_GRAPH_SNAPSHOT" 2>/dev/null || : >"$DEP_GRAPH_SNAPSHOT"

  resolve_local_ai
  resolve_active_profiles
  compute_plan
  plan_clamav_recreate "$old_sha" "$new_sha"
  plan_pending_highlight_scanner
  plan_pending_incident_service
  warn_removed_services "$old_sha" "$new_sha"
  DEPLOYMENT_SERVICES="${PLAN_SERVICES[*]} ${PLAN_IMAGE_SERVICES[*]}"
  if [ "$PLAN_CLAMAV" = "1" ] && [ "$SKIP_SCANNER" != "1" ]; then
    DEPLOYMENT_SERVICES="$CLAMAV_SERVICE $DEPLOYMENT_SERVICES"
  fi
  if [ "$PLAN_NGINX_RELOAD" = "1" ]; then
    DEPLOYMENT_SERVICES="${DEPLOYMENT_SERVICES:+$DEPLOYMENT_SERVICES }nginx"
  fi
  set_deployment_phase "planning"

  section "Changed files:"
  if [ "$FIRST_DEPLOYMENT" = "1" ]; then
    log "  (not computed — first automated deployment)"
  elif [ ! -s "$CHANGED_FILES_FILE" ]; then
    log "  (none)"
  else
    sed -n '1,50p' "$CHANGED_FILES_FILE" | sed 's/^/  /'
    local total
    total="$(wc -l <"$CHANGED_FILES_FILE" | tr -d '[:space:]')"
    if [ "$total" -gt 50 ]; then
      log "  ... and $((total - 50)) more"
    fi
  fi
  if [ "${#VERSION_ONLY_FILES[@]}" -gt 0 ]; then
    section "Release-version-only manifest changes (no rebuild):"
    printf '  %s\n' "${VERSION_ONLY_FILES[@]}"
  fi

  section "Affected services:"
  if [ "$PLAN_CLAMAV" = "1" ]; then
    log "- $CLAMAV_SERVICE (file-service scanner, recreated alone before anything else)"
  fi
  if [ "${#PLAN_SERVICES[@]}" -eq 0 ] && [ "${#PLAN_IMAGE_SERVICES[@]}" -eq 0 ]; then
    [ "$PLAN_CLAMAV" = "1" ] || log "  (none)"
  else
    [ "${#PLAN_SERVICES[@]}" -gt 0 ] && printf -- '- %s\n' "${PLAN_SERVICES[@]}"
    [ "${#PLAN_IMAGE_SERVICES[@]}" -gt 0 ] &&
      printf -- '- %s (image only)\n' "${PLAN_IMAGE_SERVICES[@]}"
  fi
  if [ -n "$PLAN_REASON" ]; then
    log "  ($PLAN_REASON)"
  fi
  if [ "${#PLAN_SHARED_IMAGES[@]}" -gt 0 ]; then
    log "Shared images (built once, every service using one is recreated from it):"
    printf '  %s\n' "${PLAN_SHARED_IMAGES[@]}"
  fi
  if [ "$PLAN_NGINX_RELOAD" = "1" ]; then
    log "- nginx (configuration reload only, no rebuild)"
  fi
  if [ "${#PLAN_INFRA_MANUAL[@]}" -gt 0 ]; then
    log ""
    log "NOTE: infrastructure compose files changed. Automated deployment never"
    log "      touches databases or the local-AI runtime; apply these by hand"
    log "      (the one exception is $CLAMAV_SERVICE, recreated here when its own block changed):"
    printf '        %s\n' "${PLAN_INFRA_MANUAL[@]}"
  fi

  assert_price_floor_target "$new_sha"
  set_price_floor_strictness "$old_sha"
  assert_required_production_config "$new_sha"

  # ─── Switch the tracked source to the exact target commit ──────────────────
  section "Checking out $new_sha..."
  git checkout --detach --quiet "$new_sha" ||
    die "git checkout of $new_sha failed — resolve it on the server; nothing was rebuilt"

  local head_sha
  head_sha="$(git rev-parse HEAD)"
  if [ "$head_sha" != "$new_sha" ]; then
    die "HEAD is $head_sha but the target is $new_sha — refusing to build"
  fi
  log "HEAD is $head_sha"

  # ─── Compose invocation ────────────────────────────────────────────────────
  resolve_gpu_overlay
  COMPOSE_ARGS=(
    --env-file "$ENV_FILE"
    -p "$COMPOSE_PROJECT"
    -f "$PROJECT_ROOT/$DB_COMPOSE_REL"
    -f "$PROJECT_ROOT/$SVC_COMPOSE_REL"
  )
  if [ -n "$GPU_OVERLAY_FILE" ]; then
    COMPOSE_ARGS+=(-f "$GPU_OVERLAY_FILE")
    log "GPU overlay: $GPU_VENDOR"
  fi
  if [ -n "$ACTIVE_PROFILES" ]; then
    export COMPOSE_PROFILES="$ACTIVE_PROFILES"
  else
    unset COMPOSE_PROFILES
  fi

  # Before anything is built or restarted.
  assert_price_floor_running

  local svc
  if [ "${#PLAN_SERVICES[@]}" -eq 0 ] && [ "${#PLAN_IMAGE_SERVICES[@]}" -eq 0 ]; then
    # Nothing to build is still a release: backed up before the scanner or nginx is touched.
    backup_before_release "$old_sha"
    # A release of the scanner's configuration alone builds nothing, and still has to reach the scanner.
    ensure_clamav_current
    local recorded=""
    if [ "$PLAN_CLAMAV" = "1" ]; then
      recorded="$CLAMAV_SERVICE"
    fi
    if [ "$PLAN_NGINX_RELOAD" = "1" ]; then
      set_deployment_phase "reloading_nginx"
      reload_nginx
      recorded="${recorded:+$recorded }nginx-reload"
    elif [ -z "$recorded" ]; then
      log ""
      log "No service is affected by this commit — nothing to build or recreate."
      recorded="(no service impact)"
    fi
    set_deployment_phase "finalizing"
    record_deployment "$new_sha" "$recorded"
    log ""
    log "Deployment successful."
    log "Recorded deployed SHA: $new_sha"
    backup_after_release || true
    return 0
  fi

  # ─── Build first, recreate second ──────────────────────────────────────────
  # A failed build must leave production running. Nothing below touches a
  # container until the build succeeds, so a compile error costs a red workflow
  # and zero downtime.
  # Before the build moves any :latest tag. From here until every service is
  # verified healthy, any failure or abort rolls back from the EXIT trap.
  snapshot_rollback_images
  ROLLBACK_ARMED=1

  section "Building services..."
  log ""
  set_deployment_phase "building"
  # Compose otherwise builds every selected image concurrently. A broad-impact
  # release can fan out to all application services and exhaust VPS CPU long
  # enough for the controlling SSH connection to time out. Keep the default
  # deliberately conservative; operators may choose a value from 1 to 4.
  # Bound the cache BEFORE building too: a string of failed deploys must never
  # leave this build with a full disk (236 GB of cache on 2026-09-25).
  cleanup_build_cache
  warn_stale_databases
  report_host_memory
  BUILD_ATTEMPTED=1
  if ! build_services; then
    err ""
    err "Build failed. No container was recreated; production is still serving"
    err "the previously deployed commit ${old_sha:-<unknown>}."
    if [ "$BUILD_STALLED" -eq 1 ]; then
      DEPLOYMENT_FAILURE_CODE="BUILD_STALLED"
      die "docker compose build stalled twice (no output); check the host memory report above before re-running"
    fi
    die "docker compose build failed"
  fi

  # After the build (as close to the migration as it can be) and before any
  # container moves. A failure dies here and the EXIT trap puts the tags back.
  backup_before_release "$old_sha"

  section "Deploying services..."
  log ""
  set_deployment_phase "deploying"
  announce_own_work
  # --no-deps: recreate ONLY these services. Without it compose walks nginx's
  #            depends_on chain and restarts healthy, unrelated containers.
  # --no-build: use exactly the images the step above produced.
  # Never --remove-orphans: the databases live in a different compose file.
  # Scaled services roll one replica at a time so the service stays available;
  # single-replica services take the original bulk path, which is faster and
  # has nothing to keep serving.
  # file-service's own scanner before anything else (ADR-262), only when the release changed it.
  ensure_clamav_current
  # The Highlight upload scanner first (ADR-259): healthy before the worker is recreated, or the deployment fails
  # here with no application container touched.
  ensure_highlight_scanner
  # The conversion worker next, alone and healthy before file-service, its only caller, is recreated.
  ensure_convert_worker_first
  # file-service next (ADR-262), alone and healthy before live, plugin and workspace (its callers) are recreated.
  ensure_file_service_first
  BULK_SERVICES=()
  for svc in "${PLAN_SERVICES[@]}"; do
    if [ "$svc" = "$FILE_SERVICE" ] && [ "$FILE_SERVICE_RECREATED" = "1" ]; then
      continue
    fi
    if [ "$svc" = "$CONVERT_WORKER_SERVICE" ] && [ "$CONVERT_WORKER_RECREATED" = "1" ]; then
      continue
    fi
    if [ "$(service_container_ids "$svc" | grep -c . || true)" -gt 1 ]; then
      if ! rolling_recreate_service "$svc"; then
        die "rolling deployment of $svc failed"
      fi
    else
      BULK_SERVICES+=("$svc")
    fi
  done

  if [ "${#BULK_SERVICES[@]}" -gt 0 ]; then
    if ! compose up -d --no-deps --no-build "${BULK_SERVICES[@]}"; then
      err ""
      for svc in "${BULK_SERVICES[@]}"; do
        dump_diagnostics "$svc"
      done
      die "docker compose up failed"
    fi
  fi

  # An image-only container reads its behaviour out of a bind-mounted config
  # file, and a restart keeps the old inode — the same trap nginx has. They are
  # force-recreated instead. A named volume (a metrics TSDB, for example)
  # survives a recreate; only `docker volume rm` destroys data, and this script
  # never does that.
  if [ "${#OTHER_IMAGE_SERVICES[@]}" -gt 0 ]; then
    if ! compose up -d --no-deps --no-build --force-recreate "${OTHER_IMAGE_SERVICES[@]}"; then
      err ""
      for svc in "${OTHER_IMAGE_SERVICES[@]}"; do
        dump_diagnostics "$svc"
      done
      die "docker compose up failed for an image-only service"
    fi
  fi

  if [ "$PLAN_NGINX_RELOAD" = "1" ]; then
    set_deployment_phase "reloading_nginx"
    reload_nginx
  fi

  # ─── Health ────────────────────────────────────────────────────────────────
  section "Health:"
  set_deployment_phase "verifying"
  local failed=()
  for svc in "${PLAN_SERVICES[@]}" "${PLAN_IMAGE_SERVICES[@]}"; do
    set_deployment_phase "verifying" "$svc"
    if ! wait_for_service_health "$svc"; then
      failed+=("$svc")
    fi
  done

  if [ "${#failed[@]}" -gt 0 ]; then
    err ""
    err "Unhealthy after deployment: ${failed[*]}"
    for svc in "${failed[@]}"; do
      dump_diagnostics "$svc"
    done
    err "The recorded deployed SHA is unchanged (${old_sha:-<none>}); databases and"
    err "volumes were not touched, and no migration was reversed."
    die "health verification failed"
  fi

  # Every service of the release is healthy on its new image: nothing to undo.
  ROLLBACK_ARMED=0

  warn_stale_scanner_signatures

  set_deployment_phase "finalizing"
  local scanner_recorded=""
  if [ "$PLAN_CLAMAV" = "1" ]; then
    scanner_recorded=" $CLAMAV_SERVICE"
  fi
  record_deployment "$new_sha" "${PLAN_SERVICES[*]} ${PLAN_IMAGE_SERVICES[*]}$scanner_recorded"

  log ""
  log "Deployment successful."
  log "Recorded deployed SHA: $new_sha"
  # An older commit deployed on purpose. Only now: a newer container that restarts would write the rows again.
  if [ -n "$old_sha" ] && git merge-base --is-ancestor "$new_sha" "$old_sha" 2>/dev/null; then
    report_unreadable_rows "$old_sha"
  fi

  backup_after_release || true

  # Last, once the result is recorded and nothing can need the old images: a slow
  # or failed clean-up can no longer change what this deployment is.
  cleanup_docker_disk
}

# A service deleted between the two commits leaves a container behind that keeps
# serving the old image. Removing containers is destructive, so this only
# reports it — the operator decides.
warn_removed_services() {
  local old="$1" new="$2"
  [ -n "$old" ] || return 0
  local old_compose="$TMP_DIR/compose.old.yml"
  git show "$old:$SVC_COMPOSE_REL" >"$old_compose" 2>/dev/null || return 0

  local svc dockerfile profiles removed=''
  # Reads the FULL catalogue (profiled services included), so a service whose
  # profile is off is still "declared" and is never reported as removed.
  while IFS='|' read -r svc dockerfile profiles; do
    [ -n "$svc" ] || continue
    if ! grep -q "^${svc}|" "$CATALOGUE_FILE"; then
      removed="${removed} ${svc}"
    fi
  done <<<"$(parse_compose_services "$old_compose")"

  if [ -n "$removed" ]; then
    log ""
    log "NOTE: these services no longer exist in the target commit:${removed}"
    log "      Their containers are still running the old image. Deployment does"
    log "      not remove containers; stop them deliberately when you are ready."
  fi
}

main "$@"

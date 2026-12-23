#!/bin/bash
# =============================================================================
# ClawAI Infrastructure Manager — THE canonical entrypoint
# =============================================================================
# One command to rule them all. Auto-detects GPU and picks the right overlay.
#
# Usage:
#   ./scripts/claw.sh [--dev|--prod] <command>
#   CLAW_ENV=prod ./scripts/claw.sh <command>
#
# GPU detection (cross-platform, auto):
#   - NVIDIA (Linux, WSL2, Windows): `nvidia-smi -L` succeeds
#   - AMD ROCm (Linux):              /dev/kfd exists
#   - Intel/Vulkan (Linux):          /dev/dri/render* exists
#   - Apple Silicon (macOS):         warned — Docker can't access Metal
#   - None:                          CPU-only (no overlay)
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

# When compose is invoked with `-f` pointing into a subdirectory (docker/),
# it stops looking for `.env` in the project root automatically. Without an
# explicit `--env-file`, `${VAR:-default}` interpolations inside the compose
# YAML silently fall back to defaults — every DB ends up with the literal
# `claw_secret` password instead of the random one in .env, and the rest of
# the stack can't authenticate. Pass --env-file on every compose call.
ENV_FILE_FLAG=""
if [ -f "$PROJECT_ROOT/.env" ]; then
  ENV_FILE_FLAG="--env-file $PROJECT_ROOT/.env"
fi

MODE="${CLAW_ENV:-dev}"
LOCAL_AI_FLAG=""

ARGS=()
for arg in "$@"; do
  case "$arg" in
    --prod)        MODE="prod" ;;
    --dev)         MODE="dev" ;;
    --local-ai)    LOCAL_AI_FLAG="true" ;;
    --no-local-ai) LOCAL_AI_FLAG="false" ;;
    *)             ARGS+=("$arg") ;;
  esac
done
set -- "${ARGS[@]}"

# ─── Local-AI mode ───────────────────────────────────────────────────────────
# CLAW_LOCAL_AI decides whether the heavy local runtimes exist at all:
# claw-ollama-service, claw-llamacpp-service, the Ollama runtime, ComfyUI,
# Stable Diffusion, their two postgres databases, and multi-GB model pulls.
# They are tagged with the `local-ai` compose profile; when the profile is not
# activated, compose never creates them.
#
# Default OFF: the app runs against external AI APIs (Ollama cloud API key,
# OpenAI, Gemini, Anthropic, ...) configured through the Connectors UI, and
# the AUTO router falls back to its built-in heuristic classifier.
#
# Precedence: --local-ai/--no-local-ai flag > CLAW_LOCAL_AI env > .env > off.
LOCAL_AI="${LOCAL_AI_FLAG:-${CLAW_LOCAL_AI:-}}"
if [ -z "$LOCAL_AI" ] && [ -f "$PROJECT_ROOT/.env" ]; then
  LOCAL_AI="$(grep -E '^CLAW_LOCAL_AI=' "$PROJECT_ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '\r' | tr '[:upper:]' '[:lower:]')"
fi
case "$LOCAL_AI" in
  true|1|yes) LOCAL_AI="true" ;;
  *)          LOCAL_AI="false" ;;
esac

if [ "$LOCAL_AI" = "true" ]; then
  export COMPOSE_PROFILES=local-ai
fi

# ─── Scraping sidecars (ADR-121) ─────────────────────────────────────────────
# CLAW_SCRAPER_PROFILES names which research-service scraping sidecars exist:
# a comma-separated subset of crawl4ai,flaresolverr,firecrawl (default: none).
# Each is a compose profile, so an unnamed one is never created. Starting a
# profile does not enable the strategy — that is DB-level, per ADR-121.
# Precedence: CLAW_SCRAPER_PROFILES env > .env > none.
ALL_SCRAPER_PROFILES="crawl4ai,flaresolverr,firecrawl"
SCRAPER_PROFILES_RAW="${CLAW_SCRAPER_PROFILES:-}"
if [ -z "$SCRAPER_PROFILES_RAW" ] && [ -f "$PROJECT_ROOT/.env" ]; then
  SCRAPER_PROFILES_RAW="$(grep -E '^CLAW_SCRAPER_PROFILES=' "$PROJECT_ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '\r')"
fi
SCRAPER_PROFILES=""
IFS=',' read -r -a _requested_scrapers <<< "$SCRAPER_PROFILES_RAW"
for _scraper in "${_requested_scrapers[@]}"; do
  _scraper="$(echo "$_scraper" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
  case "$_scraper" in
    crawl4ai|flaresolverr|firecrawl)
      SCRAPER_PROFILES="${SCRAPER_PROFILES:+$SCRAPER_PROFILES,}$_scraper" ;;
    "") ;;
    *) echo "WARNING: ignoring unknown CLAW_SCRAPER_PROFILES entry '$_scraper'" >&2 ;;
  esac
done
if [ -n "$SCRAPER_PROFILES" ]; then
  export COMPOSE_PROFILES="${COMPOSE_PROFILES:+$COMPOSE_PROFILES,}$SCRAPER_PROFILES"
fi

# ─── Incident service (Wolverine B4) ─────────────────────────────────────────
# CLAW_INCIDENT_SERVICE=true turns on the `incident` compose profile, which production's incident-service and
# pg-incident sit behind (development has no profile on them: they always run). Default: off.
# Precedence: CLAW_INCIDENT_SERVICE env > .env > off. scripts/deploy-prod.sh reads it the same way.
INCIDENT_SERVICE_FLAG="${CLAW_INCIDENT_SERVICE:-}"
if [ -z "$INCIDENT_SERVICE_FLAG" ] && [ -f "$PROJECT_ROOT/.env" ]; then
  INCIDENT_SERVICE_FLAG="$(grep -E '^CLAW_INCIDENT_SERVICE=' "$PROJECT_ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '\r' || true)"
fi
case "$(printf '%s' "$INCIDENT_SERVICE_FLAG" | tr '[:upper:]' '[:lower:]')" in
  true|1|yes) export COMPOSE_PROFILES="${COMPOSE_PROFILES:+$COMPOSE_PROFILES,}incident" ;;
esac

# Compose files for this mode
if [ "$MODE" = "prod" ]; then
  DB_FILE="$PROJECT_ROOT/docker/docker-compose.prod.databases.yml"
  SVC_FILE="$PROJECT_ROOT/docker/docker-compose.prod.services.yml"
  OLLAMA_FILE="$PROJECT_ROOT/docker/docker-compose.prod.ollama.yml"
  GPU_NVIDIA_FILE="$PROJECT_ROOT/docker/docker-compose.prod.gpu-nvidia.yml"
  OLLAMA_GPU_NVIDIA_FILE="$PROJECT_ROOT/docker/docker-compose.prod.ollama.gpu-nvidia.yml"
  GPU_ROCM_FILE="$PROJECT_ROOT/docker/docker-compose.prod.gpu-rocm.yml"
  GPU_VULKAN_FILE="$PROJECT_ROOT/docker/docker-compose.prod.gpu-vulkan.yml"
else
  DB_FILE="$PROJECT_ROOT/docker/docker-compose.dev.databases.yml"
  SVC_FILE="$PROJECT_ROOT/docker/docker-compose.dev.services.yml"
  OLLAMA_FILE="$PROJECT_ROOT/docker/docker-compose.dev.ollama.yml"
  GPU_NVIDIA_FILE="$PROJECT_ROOT/docker/docker-compose.dev.gpu-nvidia.yml"
  OLLAMA_GPU_NVIDIA_FILE="$PROJECT_ROOT/docker/docker-compose.dev.ollama.gpu-nvidia.yml"
  GPU_ROCM_FILE="$PROJECT_ROOT/docker/docker-compose.dev.gpu-rocm.yml"
  GPU_VULKAN_FILE="$PROJECT_ROOT/docker/docker-compose.dev.gpu-vulkan.yml"
fi

# -----------------------------------------------------------------------------
# Cross-platform GPU detection
# -----------------------------------------------------------------------------
GPU_OVERLAY=""
OLLAMA_GPU_OVERLAY=""
GPU_VENDOR="none"

detect_gpu() {
  local host_os
  host_os="$(uname -s)"

  # macOS — Docker can't access Metal regardless. Always CPU-only inside the container.
  if [ "$host_os" = "Darwin" ]; then
    GPU_VENDOR="metal-host-only"
    echo "ℹ macOS detected — Docker can't access Apple Silicon Metal." >&2
    echo "  llamacpp-service will run CPU-only inside the container." >&2
    echo "  For GPU: run claw-llamacpp-service natively outside Docker." >&2
    return 0
  fi

  # NVIDIA — Linux native, Linux Docker Desktop, or WSL2
  if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1; then
    if [ -f "$GPU_NVIDIA_FILE" ]; then
      GPU_VENDOR="nvidia"
      GPU_OVERLAY="-f $GPU_NVIDIA_FILE"
      if [ -f "$OLLAMA_GPU_NVIDIA_FILE" ]; then
        OLLAMA_GPU_OVERLAY="-f $OLLAMA_GPU_NVIDIA_FILE"
      fi
      local gpu_name
      gpu_name="$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1 | tr -d '\r')"
      echo "✓ NVIDIA GPU detected ($gpu_name) — enabling CUDA passthrough" >&2
      return 0
    fi
  fi

  # AMD ROCm — Linux only, requires /dev/kfd
  if [ -e /dev/kfd ] && [ -d /dev/dri ]; then
    if [ -f "$GPU_ROCM_FILE" ]; then
      GPU_VENDOR="rocm"
      GPU_OVERLAY="-f $GPU_ROCM_FILE"
      echo "✓ AMD ROCm GPU detected — enabling ROCm passthrough" >&2
      return 0
    fi
  fi

  # Intel iGPU / Intel Arc / generic Vulkan via /dev/dri render node
  if [ -d /dev/dri ] && ls /dev/dri/render* >/dev/null 2>&1; then
    if [ -f "$GPU_VULKAN_FILE" ]; then
      GPU_VENDOR="vulkan"
      GPU_OVERLAY="-f $GPU_VULKAN_FILE"
      echo "✓ Intel/Vulkan-capable GPU detected — enabling /dev/dri passthrough" >&2
      return 0
    fi
  fi

  GPU_VENDOR="none"
  echo "ℹ No GPU detected on host — running CPU-only" >&2
}

# Ensure the shared docker network exists before any `up` command.
# Compose files declare claw-network as external, so we own its lifecycle here.
# Idempotent: no-op if the network already exists.
ensure_network() {
  if ! docker network inspect claw-network >/dev/null 2>&1; then
    echo "Creating shared docker network: claw-network"
    docker network create claw-network >/dev/null
  fi
}

# Public TLS (Let's Encrypt) has to survive a rebuild.
#
# The server block in infra/nginx/public-tls/ points at this host's
# /etc/letsencrypt paths, so it is generated rather than committed. That makes
# it the one piece of the TLS setup living only in the working tree: a fresh
# clone, a `git clean`, or a restored backup wipes it while the certificate
# itself sits untouched in /etc/letsencrypt. nginx then falls through to the
# default mkcert block and serves a certificate no browser trusts.
#
# That failure is silent. Nothing is down, no container is unhealthy, and no
# service logs a line about it — the first report comes from a visitor staring
# at a security warning. So put the block back from the certificate already on
# disk before anything starts, and say so out loud when it cannot be done.
#
# Never fatal: a laptop on claw.local has no public certificate and must still
# come up normally.
ensure_public_tls() {
  local hostname_value dropin

  hostname_value="${CLAW_HOSTNAME:-}"
  if [ -z "$hostname_value" ] && [ -f "$PROJECT_ROOT/.env" ]; then
    hostname_value="$(grep -E '^CLAW_HOSTNAME=' "$PROJECT_ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '\r')"
  fi
  if [ -z "$hostname_value" ]; then
    return 0
  fi

  # The same names install-letsencrypt.sh refuses to send to a public CA. A
  # laptop is a supported configuration, not a warning to print on every start.
  case "$hostname_value" in
    localhost|*.localhost|*.local|*.internal|*.lan|*.home|*.corp|*.test|*.example|*.invalid)
      return 0 ;;
  esac
  if [[ "$hostname_value" != *.* ]] || [[ "$hostname_value" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
    return 0
  fi

  dropin="$PROJECT_ROOT/infra/nginx/public-tls/$hostname_value.conf"
  if [ -f "$dropin" ]; then
    return 0
  fi

  echo "Public TLS block for $hostname_value is missing — restoring it from the certificate on disk..."
  if bash "$SCRIPT_DIR/install-letsencrypt.sh" --restore-only; then
    echo "Public TLS restored for $hostname_value."
  else
    echo "" >&2
    echo "WARNING: could not restore public TLS for $hostname_value." >&2
    echo "         nginx will serve the mkcert certificate, which no browser trusts" >&2
    echo "         on a public hostname. The stack still runs; visitors get a" >&2
    echo "         certificate warning until this is fixed:" >&2
    echo "           bash scripts/install-letsencrypt.sh" >&2
    echo "" >&2
  fi
  return 0
}

# Preflight checks for any `up`-style command. Catches the two most common
# server-side failures BEFORE compose runs and burns the user 60s of pointless
# container starts that crash with cryptic messages:
#   1. No .env at the project root  → compose can't interpolate ${PG_*_PASSWORD}
#      and every postgres container starts with the default `claw_secret`,
#      which then fails to match the per-service DATABASE_URL.
#   2. Missing certs                → every backend service crashes at boot with
#      `ENOENT: no such file or directory, open '/certs/claw.crt'`.
# A WARNING is enough — we still let the user proceed in case they know what
# they are doing — but we exit early on missing .env because there's nothing
# useful that can happen without it.
preflight_up() {
  local fatal=0
  if [ ! -f "$PROJECT_ROOT/.env" ]; then
    echo ""
    echo "ERROR: $PROJECT_ROOT/.env is missing."
    echo "       docker compose needs it to interpolate every PG_*_PASSWORD,"
    echo "       MONGO_PASSWORD, JWT_SECRET, etc. Without it, services start"
    echo "       with stale fallback values and the postgres password mismatch"
    echo "       will reject every connection."
    echo ""
    echo "Run one of:"
    echo "   ./scripts/install.sh          # interactive, generates fresh secrets"
    echo "   ./scripts/setup.sh            # quick path: copies .env.example → .env"
    echo ""
    fatal=1
  fi
  if [ ! -f "$PROJECT_ROOT/certs/claw.crt" ] || \
     [ ! -f "$PROJECT_ROOT/certs/claw.key" ] || \
     [ ! -f "$PROJECT_ROOT/certs/rootCA.pem" ]; then
    echo ""
    echo "WARNING: $PROJECT_ROOT/certs is missing one or more of claw.crt / claw.key / rootCA.pem."
    echo "         Every backend service mounts ./certs:/certs:ro and will fall back to"
    echo "         HTTP (with a noisy startup warning) instead of HTTPS."
    echo "         Generate them with: ./scripts/install-tls.sh"
    echo ""
  fi
  if [ "$fatal" -ne 0 ]; then
    exit 1
  fi
}

# Compose-merged file flags for the services group (with optional GPU overlay).
build_svc_compose_flags() {
  if [ -n "$GPU_OVERLAY" ]; then
    echo "-f $SVC_FILE $GPU_OVERLAY"
  else
    echo "-f $SVC_FILE"
  fi
}

# Compose-merged file flags for the Ollama group (with optional NVIDIA GPU overlay).
build_ollama_compose_flags() {
  if [ -n "$OLLAMA_GPU_OVERLAY" ]; then
    echo "-f $OLLAMA_FILE $OLLAMA_GPU_OVERLAY"
  else
    echo "-f $OLLAMA_FILE"
  fi
}

case "$1" in
  up)
    preflight_up
    detect_gpu
    ensure_network
    SVC_FLAGS=$(build_svc_compose_flags)
    echo "Starting all ClawAI services ($MODE mode, gpu=$GPU_VENDOR, local-ai=$LOCAL_AI)..."
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" up -d
    echo "Waiting for databases to become healthy..."
    sleep 10
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS up -d
    if [ "$LOCAL_AI" = "true" ]; then
      OLLAMA_FLAGS=$(build_ollama_compose_flags)
      echo "Starting local-AI runtime (Ollama / ComfyUI / Stable Diffusion)..."
      # shellcheck disable=SC2086
      docker compose $ENV_FILE_FLAG -p claw $OLLAMA_FLAGS up -d
    else
      echo "Local-AI runtime SKIPPED — external AI APIs only."
      echo "  Configure a provider (Ollama API key, OpenAI, Gemini, ...) in the Connectors UI."
      echo "  Enable local models later with:  ./scripts/claw.sh --local-ai up"
    fi
    ensure_public_tls
    echo "All services started."
    ;;
  down)
    echo "Stopping all ClawAI services ($MODE mode)..."
    # Force the local-ai profile for teardown so any local runtime containers
    # started in a previous `--local-ai up` are removed even when this `down`
    # was invoked without the flag. Harmless when nothing profiled is running.
    # Scraper profiles too (ADR-121), so sidecars from an earlier run go as well.
    # highlight-scan: the optional upload scanner of Highlight Studio (ADR-259), so `down` removes it too.
    export COMPOSE_PROFILES="local-ai,highlight-scan,incident,$ALL_SCRAPER_PROFILES"
    SVC_FLAGS=$(build_svc_compose_flags)
    OLLAMA_FLAGS=$(build_ollama_compose_flags)
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS down
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw $OLLAMA_FLAGS down
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" down
    echo "All services stopped."
    ;;
  reset:credentials)
    # Recovery path for the "Authentication failed" / "ACCESS-REFUSED PLAIN"
    # cascade that hits when .env has been regenerated but the database
    # volumes still hold the OLD passwords. Wipes ONLY credential-bearing
    # volumes (postgres + mongo + rabbitmq), plus the two Highlight Studio file
    # volumes whose rows live in pg-live (without them they are orphans).
    # Spares file uploads, model
    # weights, vector index data, redis state, and cert material.
    if [ "${CLAW_FORCE:-0}" != "1" ]; then
      echo "This will WIPE every Claw postgres database (auth, chat, connector,"
      echo "routing, memory, files, ollama, images, file-generations, workspace,"
      echo "agent, research, payments, llamacpp, thread-generation, threads, plugin, live, incident),"
      echo "MongoDB, and RabbitMQ state, plus the Highlight Studio work and clip files"
      echo "(their database rows go with the live database, so the files would be orphans)."
      echo "That INCLUDES the payment database: subscriptions, invoices and"
      echo "payment history are financial records and are NOT recoverable."
      echo "All other"
      echo "data volumes (file uploads, model weights, redis, certs) are kept."
      echo ""
      printf "Type RESET to confirm: "
      read -r CONFIRM
      if [ "$CONFIRM" != "RESET" ]; then
        echo "Aborted."
        exit 1
      fi
    fi
    echo "Stopping all claw containers (force, with volume detach)..."
    docker ps -aq --filter "name=claw-" | xargs -r docker rm -f -v >/dev/null 2>&1 || true
    sleep 2
    echo "Removing credential-bearing volumes..."
    for vol in \
      claw_mongo-data \
      claw_mongo-security-watchdog-data \
      claw_rabbitmq-data \
      claw_pg-auth-data \
      claw_pg-chat-data \
      claw_pg-connector-data \
      claw_pg-routing-data \
      claw_pg-memory-data \
      claw_pg-files-data \
      claw_pg-ollama-data \
      claw_pg-images-data \
      claw_pg-file-generations-data \
      claw_pg-workspace-data \
      claw_pg-agent-data \
      claw_pg-research-data \
      claw_pg-payments-data \
      claw_pg-llamacpp-data \
      claw_pg-thread-generation-data \
      claw_pg-threads-data \
      claw_pg-plugin-data \
      claw_pg-live-data \
      claw_pg-incident-data \
      claw_highlight-work-data \
      claw_highlight-clips-data \
    ; do
      if docker volume inspect "$vol" >/dev/null 2>&1; then
        docker volume rm "$vol" >/dev/null 2>&1 && echo "  removed: $vol" || echo "  FAILED: $vol (still attached?)"
      fi
    done
    echo ""
    echo "Done. Next:  ./scripts/claw.sh up"
    ;;
  db:up)
    preflight_up
    ensure_network
    echo "Starting databases + infrastructure ($MODE mode)..."
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" up -d
    ;;
  db:down)
    echo "Stopping databases + infrastructure ($MODE mode)..."
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" down
    ;;
  services:up)
    preflight_up
    detect_gpu
    ensure_network
    SVC_FLAGS=$(build_svc_compose_flags)
    echo "Starting backend + frontend services ($MODE mode, gpu=$GPU_VENDOR)..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS up -d
    ensure_public_tls
    ;;
  services:down)
    SVC_FLAGS=$(build_svc_compose_flags)
    echo "Stopping backend + frontend services ($MODE mode)..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw $SVC_FLAGS down
    ;;
  services:rebuild)
    preflight_up
    detect_gpu
    ensure_network
    SVC_FLAGS=$(build_svc_compose_flags)
    echo "Building backend + frontend services in parallel ($MODE mode, gpu=$GPU_VENDOR)..."
    # Split into explicit build + up so progress for the parallel build phase
    # is unambiguous and not interleaved with the container-start phase.
    # Docker Compose v2 builds across services concurrently by default; this
    # invocation passes no service list so every service in the stitched
    # compose files is included.
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS build --progress plain
    echo "Starting backend + frontend services..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS up -d --no-build
    ensure_public_tls
    ;;
  service:recreate)
    # Recreate ONE service so it re-reads .env.
    #
    # Exists because `env_file` is consulted when a container is CREATED, never
    # afterwards: an operator who edits .env on the box and runs
    # `docker restart` sees no change and reasonably concludes the variable does
    # not work. `up` is not the answer either — it takes no service argument and
    # brings the whole stack up, which is how an unrelated service gets
    # recreated out from under a running deployment.
    #
    # Does NOT rebuild. A NEXT_PUBLIC_ value is baked into the frontend image at
    # build time and is unaffected by this command; use service:rebuild for one.
    if [ -z "$2" ]; then
      echo "Usage: ./scripts/claw.sh [--dev|--prod] service:recreate <service> [service...]" >&2
      exit 1
    fi
    preflight_up
    detect_gpu
    ensure_network
    SVC_FLAGS=$(build_svc_compose_flags)
    echo "Recreating ${*:2} ($MODE mode) so it re-reads .env..."
    # --no-deps keeps this to the one service. Without it compose recreates
    # everything the service depends on, which on this stack reaches the
    # databases.
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS up -d --no-deps --force-recreate --no-build "${@:2}"
    ;;
  service:rebuild)
    # Rebuild ONE service's image, then recreate it.
    #
    # Required for any build-time value — every NEXT_PUBLIC_ variable is passed
    # as a build arg and inlined by `next build`, so no restart or recreate can
    # ever pick a changed one up. services:rebuild would do it too, at the cost
    # of rebuilding all eighteen services to change one string.
    if [ -z "$2" ]; then
      echo "Usage: ./scripts/claw.sh [--dev|--prod] service:rebuild <service> [service...]" >&2
      exit 1
    fi
    preflight_up
    detect_gpu
    ensure_network
    SVC_FLAGS=$(build_svc_compose_flags)
    echo "Rebuilding ${*:2} ($MODE mode, gpu=$GPU_VENDOR)..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS build --progress plain "${@:2}"
    echo "Recreating ${*:2}..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS up -d --no-deps --force-recreate --no-build "${@:2}"
    ensure_public_tls
    ;;
  ollama:up)
    # Explicit request for the local runtime — always activate the profile,
    # regardless of the default local-ai setting.
    export COMPOSE_PROFILES=local-ai
    detect_gpu
    ensure_network
    OLLAMA_FLAGS=$(build_ollama_compose_flags)
    echo "Starting Ollama runtime ($MODE mode)..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw $OLLAMA_FLAGS up -d
    ;;
  ollama:down)
    export COMPOSE_PROFILES=local-ai
    OLLAMA_FLAGS=$(build_ollama_compose_flags)
    echo "Stopping Ollama runtime ($MODE mode)..."
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw $OLLAMA_FLAGS down
    ;;
  status)
    detect_gpu
    # Force the profile so the status view includes any running local runtime.
    export COMPOSE_PROFILES="local-ai,highlight-scan,incident,$ALL_SCRAPER_PROFILES"
    SVC_FLAGS=$(build_svc_compose_flags)
    OLLAMA_FLAGS=$(build_ollama_compose_flags)
    echo "=== ClawAI Status ($MODE mode, gpu=$GPU_VENDOR, local-ai=$LOCAL_AI) ==="
    echo ""
    echo "--- Databases + Infrastructure ---"
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" ps
    echo ""
    echo "--- Backend + Frontend Services ---"
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw -f "$DB_FILE" $SVC_FLAGS ps
    echo ""
    echo "--- Ollama Runtime ---"
    # shellcheck disable=SC2086
    docker compose $ENV_FILE_FLAG -p claw $OLLAMA_FLAGS ps
    ;;
  gpu)
    # Diagnostic: show what GPU detection finds without starting anything.
    detect_gpu
    echo "GPU vendor: $GPU_VENDOR"
    if [ -n "$GPU_OVERLAY" ]; then
      echo "GPU overlay: $GPU_OVERLAY"
    fi
    ;;
  logs)
    SVC_FLAGS=$(build_svc_compose_flags)
    if [ -n "$2" ]; then
      # shellcheck disable=SC2086
      docker compose $ENV_FILE_FLAG -p claw $SVC_FLAGS -f "$DB_FILE" -f "$OLLAMA_FILE" logs -f "$2"
    else
      # shellcheck disable=SC2086
      docker compose $ENV_FILE_FLAG -p claw $SVC_FLAGS logs -f
    fi
    ;;
  *)
    echo "ClawAI Infrastructure Manager — THE canonical entrypoint"
    echo ""
    echo "Usage: ./scripts/claw.sh [--dev|--prod] <command>"
    echo ""
    echo "Flags:"
    echo "  --dev             Use development compose files (default)"
    echo "  --prod            Use production compose files"
    echo "  --local-ai        Include the heavy local-AI runtime (Ollama, ComfyUI,"
    echo "                    Stable Diffusion, llamacpp) and its databases"
    echo "  --no-local-ai     Exclude the local-AI runtime (default) — external"
    echo "                    AI APIs only (Ollama API key, OpenAI, Gemini, ...)"
    echo ""
    echo "  Environment variables CLAW_ENV=dev|prod and CLAW_LOCAL_AI=true|false"
    echo "  are also honoured (flag > env > .env > off)."
    echo ""
    echo "Commands:"
    echo "  up                Start everything (databases -> services -> ollama)"
    echo "  down              Stop everything (services -> ollama -> databases)"
    echo "  db:up             Start databases + infrastructure only"
    echo "  db:down           Stop databases + infrastructure only"
    echo "  services:up       Start backend + frontend services only"
    echo "  services:down     Stop backend + frontend services only"
    echo "  services:rebuild  Rebuild and start backend + frontend services"
    echo "  service:recreate <svc>  Recreate ONE service so it re-reads .env"
    echo "                          (env_file is read at create, not on restart)"
    echo "  service:rebuild <svc>   Rebuild ONE service's image, then recreate it"
    echo "                          (required for NEXT_PUBLIC_* — baked at build)"
    echo "  ollama:up         Start Ollama LLM runtime"
    echo "  ollama:down       Stop Ollama LLM runtime"
    echo "  status            Show status of all groups"
    echo "  gpu               Show detected GPU vendor + overlay file"
    echo "  logs [service]    Follow logs (optionally for a specific service)"
    echo ""
    echo "GPU passthrough is auto-detected on every up/services:up/services:rebuild:"
    echo "  - NVIDIA (CUDA)        — nvidia-smi found"
    echo "  - AMD ROCm             — /dev/kfd exists"
    echo "  - Intel/Vulkan         — /dev/dri/render* exists"
    echo "  - Apple Silicon Metal  — Docker can't access; runs CPU-only"
    echo ""
    echo "Examples:"
    echo "  ./scripts/claw.sh up                  # Dev, external AI APIs only (light)"
    echo "  ./scripts/claw.sh --local-ai up       # Dev + full local-AI runtime"
    echo "  ./scripts/claw.sh --prod up           # Production, external AI APIs only"
    echo "  ./scripts/claw.sh --prod --local-ai up"
    echo "  ./scripts/claw.sh gpu                 # Just probe and report"
    echo "  ./scripts/claw.sh --prod services:rebuild"
    ;;
esac

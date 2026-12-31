# Docker Development Guide

## Overview

ClawAI runs as a fully containerized development environment using split Docker
Compose files. The complete profile contains <!-- count:services -->23<!-- /count --> backend services, their owned
databases, shared infrastructure, a reverse proxy, the frontend, and optional
local-AI runtimes.

Almost all containers share the `claw-network` bridge network and read environment variables from a single root `.env` file. The
exceptions are the ones that open untrusted files or pages: they sit on their own networks and get no `.env`
([file conversion worker](#file-conversion-worker-convert-worker-network-claw-convert-link), highlight worker, scraping sidecars).

---

## Container Inventory

### Infrastructure

| Container                 | Image                           | Host Port  | Internal Port | Purpose                                |
| ------------------------- | ------------------------------- | ---------- | ------------- | -------------------------------------- |
| claw-pg-auth              | pgvector/pgvector:pg16-bookworm | 5441       | 5432          | PostgreSQL for auth service            |
| claw-pg-chat              | pgvector/pgvector:pg16-bookworm | 5442       | 5432          | PostgreSQL for chat service            |
| claw-pg-connector         | pgvector/pgvector:pg16-bookworm | 5443       | 5432          | PostgreSQL for connector service       |
| claw-pg-routing           | pgvector/pgvector:pg16-bookworm | 5444       | 5432          | PostgreSQL for routing service         |
| claw-pg-memory            | pgvector/pgvector:pg16-bookworm | 5445       | 5432          | PostgreSQL for memory service          |
| claw-pg-files             | pgvector/pgvector:pg16-bookworm | 5446       | 5432          | PostgreSQL for file service            |
| claw-pg-ollama            | pgvector/pgvector:pg16-bookworm | 5447       | 5432          | PostgreSQL for ollama service          |
| claw-pg-images            | pgvector/pgvector:pg16-bookworm | 5448       | 5432          | PostgreSQL for image service           |
| claw-pg-file-generations  | pgvector/pgvector:pg16-bookworm | 5449       | 5432          | PostgreSQL for file generation service |
| claw-pg-workspace         | pgvector/pgvector:pg16-bookworm | 5450       | 5432          | PostgreSQL for workspace service       |
| claw-pg-agent             | pgvector/pgvector:pg16-bookworm | 5451       | 5432          | PostgreSQL for agent service           |
| claw-pg-research          | pgvector/pgvector:pg16-bookworm | 5452       | 5432          | PostgreSQL for research service        |
| claw-pg-payments          | pgvector/pgvector:pg16-bookworm | 5453       | 5432          | PostgreSQL for payment service         |
| claw-pg-llamacpp          | pgvector/pgvector:pg16-bookworm | 5454       | 5432          | PostgreSQL for llama.cpp service       |
| claw-pg-thread-generation | pgvector/pgvector:pg16-bookworm | 5457       | 5432          | PostgreSQL for thread generation       |
| claw-pg-threads           | pgvector/pgvector:pg16-bookworm | 5458       | 5432          | PostgreSQL for threads service         |
| claw-pg-plugin            | pgvector/pgvector:pg16-bookworm | 5459       | 5432          | PostgreSQL for plugin service          |
| claw-pg-live              | pgvector/pgvector:pg16-bookworm | 5460       | 5432          | PostgreSQL for live service            |
| claw-pg-incident          | pgvector/pgvector:pg16-bookworm | 5461       | 5432          | PostgreSQL for incident service        |
| claw-mongodb              | mongo:7                         | 27018      | 27017         | MongoDB for audit, client/server logs  |
| claw-redis                | redis:7-alpine                  | 6380       | 6379          | Redis cache and session store          |
| claw-rabbitmq             | rabbitmq:3-management-alpine    | 5672/15672 | 5672/15672    | Message broker with management UI      |
| claw-ollama               | ollama/ollama:latest            | 11434      | 11434         | Local AI runtime (LLM inference)       |

### Backend Services

| Container                      | Dockerfile                                         | Host Port | Purpose                          |
| ------------------------------ | -------------------------------------------------- | --------- | -------------------------------- |
| claw-auth-service              | apps/claw-auth-service/Dockerfile.dev              | 4001      | Authentication, users, RBAC      |
| claw-chat-service              | apps/claw-chat-service/Dockerfile.dev              | 4002      | Threads, messages, AI execution  |
| claw-connector-service         | apps/claw-connector-service/Dockerfile.dev         | 4003      | Cloud provider management        |
| claw-routing-service           | apps/claw-routing-service/Dockerfile.dev           | 4004      | Intelligent model routing        |
| claw-memory-service            | apps/claw-memory-service/Dockerfile.dev            | 4005      | Memory and context packs         |
| claw-file-service              | apps/claw-file-service/Dockerfile.dev              | 4006      | File upload and chunking         |
| claw-audit-service             | apps/claw-audit-service/Dockerfile.dev             | 4007      | Audit logs and usage tracking    |
| claw-ollama-service            | apps/claw-ollama-service/Dockerfile.dev            | 4008      | Ollama model management          |
| claw-health-service            | apps/claw-health-service/Dockerfile.dev            | 4009      | Aggregated health checks         |
| claw-client-logs-service       | apps/claw-client-logs-service/Dockerfile.dev       | 4010      | Frontend log ingestion           |
| claw-server-logs-service       | apps/claw-server-logs-service/Dockerfile.dev       | 4011      | Backend log aggregation          |
| claw-image-service             | apps/claw-image-service/Dockerfile.dev             | 4012      | AI image generation              |
| claw-file-generation-service   | apps/claw-file-generation-service/Dockerfile.dev   | 4013      | AI file generation               |
| claw-workspace-service         | apps/claw-workspace-service/Dockerfile.dev         | 4014      | Workspace connectors and actions |
| claw-agent-service             | apps/claw-agent-service/Dockerfile.dev             | 4015      | Desktop agent                    |
| claw-research-service          | apps/claw-research-service/Dockerfile.dev          | 4016      | Research orchestration           |
| claw-llamacpp-service          | apps/claw-llamacpp-service/Dockerfile.dev          | 4017      | Local llama.cpp runtime          |
| claw-payment-service           | apps/claw-payment-service/Dockerfile.dev           | 4018      | Subscriptions and payments       |
| claw-threads-service           | apps/claw-threads-service/Dockerfile.dev           | 4019      | Public Thread publications       |
| claw-thread-generation-service | apps/claw-thread-generation-service/Dockerfile.dev | 4020      | Durable Thread generation jobs   |
| claw-plugin-service            | apps/claw-plugin-service/Dockerfile.dev            | 4021      | Plugin and MCP catalog           |
| claw-live-service              | apps/claw-live-service/Dockerfile.dev              | 4022      | Live stream analysis (ffmpeg)    |
| claw-incident-service          | apps/claw-incident-service/Dockerfile.dev          | 4024      | Coding-agent diagnostic reports  |
| claw-convert-worker            | apps/claw-convert-worker/Dockerfile.dev            | none      | Opens and converts users' files  |

**One image, two production containers (Highlight Studio, 2026-11-29).** Development runs ONE
`claw-live-service` with `LIVE_ROLE=all`: the API, Live Intelligence and the Highlight Studio worker in one
process, with both highlight volumes mounted. Production splits the same image (`image: claw-live-service`,
built once by the deployer) into `claw-live-service` (`LIVE_ROLE=api`) and `claw-highlight-worker`
(`LIVE_ROLE=highlight-worker`): 2 CPUs, 3 GiB without swap, 256 processes, no capabilities,
`no-new-privileges`, `oom_score_adj 500`, `init`, 30 s stop grace, no port, **no `env_file`** (an explicit variable
list whose only secret is `HIGHLIGHT_WORKER_TOKEN`), only `certs/rootCA.pem` mounted, a restricted database role, and a
heartbeat-file healthcheck. It reaches keys and billing only through live-service's worker gateway
([ADR-237](../13-adr/adr-237-highlight-studio.md)). Only `api` and `all` run migrations and seeds (the live entrypoints). Both live
images carry fontconfig and the Noto fonts for captions in all 13 UI languages, and their builds fail
unless ffmpeg has libx264, AAC, `ass`, `scdet`, `ebur128`, `silencedetect`, `loudnorm`, `boxblur`, `overlay` and
`thumbnail`. Both live images also bake in the word-timing model
(`/opt/claw-models/highlight-word-timing/model.onnx`, wav2vec2-base-960h int8, 95 MB, Apache-2.0), downloaded from
one pinned Hugging Face revision and checked against its SHA-256 (ADR-247); the production build keeps only the Linux
`onnxruntime-node` libraries. Operations:
[runbook-highlight-worker](../11-runbooks/runbook-highlight-worker.md).

**One image, two production containers (deep research, 2026-12-17).** Development runs ONE `claw-research-service`
with `RESEARCH_ROLE=all` (the API and the job worker in one process). Production splits the same image
(`image: claw-research-service`, built once by the deployer, shared with `research-browser`) into
`claw-research-service` (`RESEARCH_ROLE=api`: HTTP, seeds, sweeps, never a job) and `claw-research-worker`
(`RESEARCH_ROLE=worker`: deep research jobs only): 1 CPU, 2 GiB without swap (`memswap_limit` equals `mem_limit`),
256 processes, no capabilities, `no-new-privileges`, `oom_score_adj 500`, `init`, 30 s stop grace, **no published port
and no HTTP server**, heartbeat-file healthcheck (`<tmp>/research-worker.heartbeat`, under 60 s old; written only while the job loop ticks). It keeps
`env_file: ../.env` and exactly research-service's networks (the scraper networks and `research-browser-link`), because
it reads pages through the same tiers; it starts only after research-service is healthy. `RESEARCH_ROLE` is set by
compose, never in `.env`: production refuses to boot with it unset or `all`, so a deploy can never leave jobs with no
runner or with two. Only `api`, `all` and unset hand over to the generic Prisma entrypoint; the worker never migrates
or seeds (`apps/claw-research-service/docker-entrypoint.prod.sh`). SIGTERM gives a job back at once (shutdown hooks
are on in both roles). Every number the worker obeys (jobs at once, fetches in flight, headless share, memory pause,
tick, lease, sweep, back-off) is a `research.deepWorker.*` registry setting. Operations:
[runbook-research-worker](../11-runbooks/runbook-research-worker.md).

**Networks of the Highlight worker (production only).** The worker decodes untrusted media, so it is never on
`claw-network`. It is on `claw-highlight-link` (with `live-service` and `highlight-db-relay`),
`claw-highlight-egress` (with `highlight-egress`) and `claw-highlight-scan` (with the upload scanner
`highlight-clamav`, ADR-259), all three `internal: true` with
`gateway_mode_ipv4: isolated` and `inhibit_ipv4: 'true'`, which leave the Docker host without an address on them
(`internal: true` alone does not). `highlight-egress` is the only member of the ordinary bridge
`claw-highlight-uplink`. The two sidecars are two more containers of the `claw-live-service` image with their own
command: `highlight-db-relay` (bytes to `pg-live:5432`; also on `claw-network`) and `highlight-egress` (a forward
proxy for public addresses on ports 80 and 443). Compose creates the five networks; `scripts/claw.sh` still owns
`claw-network` only. Details and proof: the runbook's "Network boundary".

**`highlight-clamav` (the upload scanner, ADR-259).** The official `clamav/clamav-debian` image pinned by version
and digest, not built here: uid 1000, read-only root, every capability dropped, `no-new-privileges`, 2 CPUs, 3 GiB
with no swap, 128 processes, no published port, no `.env`, the `clamdcheck.sh` health check, and the
`infra/clamav` directory mounted read-only as its configuration. Signatures and the scan scratch folder are on the
named volume `highlight-clamav-data`. It is on `claw-highlight-scan` (the worker is its only neighbour) and on
`claw-highlight-scan-uplink` (an ordinary bridge holding only the scanner, for `freshclam`). The existing `clamav`
container in the databases file is file-service's and is not used here. In development it is the optional compose
profile `highlight-scan` (`COMPOSE_PROFILES=highlight-scan ./scripts/claw.sh up`) on `claw-network`; without it
`HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP=true` in `.env` is the one explicit switch that skips the scan (never in production).
In production the deployer makes it healthy BEFORE it recreates the worker (`ensure_highlight_scanner`, bounded by
`CLAW_DEPLOY_HEALTH_TIMEOUT`), its signatures live on `highlight-clamav-data` and survive every recreate, and the host
budget (about 1 GiB resident, 3 GiB cap, beside the worker's 3 GiB; the 16 GB host figure is unverified) is in the
runbook's "Host budget".

**`clamav` (file-service's scanner, ADR-262), in the databases files.** Pinned by version and digest to the same image as
`highlight-clamav` (`clamav-debian:1.5.5`; a floating `stable` moves between pulls), published on loopback only in production.
The `infra/clamav-fileservice` directory is mounted read-only at `/etc/claw-clamd` and the container's command copies its
`clamd.conf` over `/etc/clamav/clamd.conf` before `/init` (and exits if it cannot): size limits 2147483647 and
`AlertExceedsMax yes`, because clamd skips an archive member above 100 MiB and still answers `OK`. Watchdog, health check,
`oom_score_adj -900` and the `clamav-data` signature volume are unchanged. It lives in a database file, which the deployer
otherwise never applies; it recreates this ONE service (alone, healthy before anything else) when its block or
`infra/clamav-fileservice` changed in the release. Outside a release: `./scripts/claw.sh --prod db:up` for a compose
change, `docker restart claw-clamav` for a `clamd.conf` edit (runbook-clamav-unreachable, "The image and the
configuration").

### Proxy and Frontend (2 containers)

| Container     | Image            | Host Port | Purpose                               |
| ------------- | ---------------- | --------- | ------------------------------------- |
| claw-nginx    | nginx:alpine     | 4000      | Reverse proxy routing to all services |
| claw-frontend | Custom (Next.js) | 3000      | Web UI (Turbopack hot reload)         |

---

## Starting and Stopping

### Full Stack (Single Compose File)

```bash
# Start everything
./scripts/claw.sh up -d

# Stop everything
./scripts/claw.sh down

# Stop and remove volumes (DESTRUCTIVE - deletes all data)
./scripts/claw.sh down && docker volume ls -q --filter name=claw_ | xargs -r docker volume rm
```

### Using the Management Script

The `scripts/claw.sh` script provides granular control with separate compose files for databases, services, and Ollama:

```bash
# Start all (dev mode, default)
./scripts/claw.sh up

# Stop all
./scripts/claw.sh down

# Check status
./scripts/claw.sh status

# Production mode
./scripts/claw.sh --prod up
```

### Checking that a built service starts

`node tools/qa/start-service-image.mjs <service>` builds one production image and starts it against throwaway data
stores, without the running stack, a published port or your `.env`. It prints `PASS` or the start error lines. When to
run it and its options: [verify-a-batch-live](../../skills/verify-a-batch-live.md#4-start-the-built-service-image-once-before-the-push).

### Starting Individual Services

```bash
# Rebuild and start a single service
./scripts/claw.sh service:rebuild chat-service

# Start only infrastructure (databases, Redis, RabbitMQ)
./scripts/claw.sh db:up

# Restart a single service
docker restart claw-auth-service
```

---

## Container Dependencies and Startup Order

Docker Compose health checks enforce the correct startup order:

```
Layer 1 (no dependencies):
  pg-auth, pg-chat, pg-connector, pg-routing, pg-memory, pg-files,
  pg-ollama, pg-images, pg-file-generations, mongodb, redis, rabbitmq, ollama

Layer 2 (depends on Layer 1 being healthy):
  auth-service      → pg-auth, redis, rabbitmq
  chat-service      → pg-chat, redis, rabbitmq
  connector-service → pg-connector, redis, rabbitmq
  routing-service   → pg-routing, redis, rabbitmq
  memory-service    → pg-memory, redis, rabbitmq
  file-service      → pg-files, redis, rabbitmq
  audit-service     → mongodb, redis, rabbitmq
  ollama-service    → pg-ollama, redis, rabbitmq
  image-service     → pg-images, redis, rabbitmq
  client-logs-service → mongodb, redis, rabbitmq
  server-logs-service → mongodb, redis, rabbitmq
  health-service    → redis, rabbitmq

Layer 3 (depends on all services being healthy):
  nginx → all 22 backend services

Layer 4:
  frontend → nginx (service_started, not health check)
```

Each PostgreSQL service uses `pg_isready` health checks (10s interval, 5 retries). Backend services use `wget` against their `/api/v1/health` endpoint (15s interval, 10 retries, 45s start period). RabbitMQ uses `rabbitmq-diagnostics check_running`. Ollama uses `ollama list` with a 30s start period to allow model auto-pulling.

---

## Volume Management

### Named Volumes

| Volume                   | Container                                             | Mount Point                      | Purpose                                                                    |
| ------------------------ | ----------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------- |
| pg-auth-data             | claw-pg-auth                                          | /var/lib/postgresql/data         | Auth database files                                                        |
| pg-chat-data             | claw-pg-chat                                          | /var/lib/postgresql/data         | Chat database files                                                        |
| pg-connector-data        | claw-pg-connector                                     | /var/lib/postgresql/data         | Connector database files                                                   |
| pg-routing-data          | claw-pg-routing                                       | /var/lib/postgresql/data         | Routing database files                                                     |
| pg-memory-data           | claw-pg-memory                                        | /var/lib/postgresql/data         | Memory database files                                                      |
| pg-files-data            | claw-pg-files                                         | /var/lib/postgresql/data         | Files database files                                                       |
| pg-ollama-data           | claw-pg-ollama                                        | /var/lib/postgresql/data         | Ollama database files                                                      |
| pg-images-data           | claw-pg-images                                        | /var/lib/postgresql/data         | Images database files                                                      |
| pg-file-generations-data | claw-pg-file-generations                              | /var/lib/postgresql/data         | File generations DB files                                                  |
| mongo-data               | claw-mongodb                                          | /data/db                         | MongoDB data files                                                         |
| redis-data               | claw-redis                                            | /data                            | Redis persistence                                                          |
| rabbitmq-data            | claw-rabbitmq                                         | /var/lib/rabbitmq                | RabbitMQ state and queues                                                  |
| ollama-data              | claw-ollama                                           | /root/.ollama                    | Downloaded AI models                                                       |
| file-storage-data        | claw-file-service                                     | /data/files                      | Uploaded user files                                                        |
| highlight-work-data      | claw-highlight-worker (prod), claw-live-service (dev) | /var/lib/claw-highlights/work    | Highlight Studio source, audio and frames while a job runs                 |
| highlight-clips-data     | claw-highlight-worker + claw-live-service             | /var/lib/claw-highlights/clips   | Finished Highlight Studio clips (retention days)                           |
| highlight-upload-data    | claw-live-service (rw) + claw-highlight-worker (ro)   | /var/lib/claw-highlights/uploads | Video files users uploaded as a job's source (ADR-254), swept after 1 hour |

### Host-Mounted Volumes (Hot Reload)

Backend services mount their `src/` and `prisma/` directories from the host for hot reload:

```
./apps/claw-<service>/src    → /app/apps/claw-<service>/src
./apps/claw-<service>/prisma → /app/apps/claw-<service>/prisma
```

The frontend mounts `src/` and `public/`:

```
./apps/claw-frontend/src    → /app/src
./apps/claw-frontend/public → /app/public
```

Nginx mounts its config read-only:

```
./infra/nginx/nginx.conf → /etc/nginx/nginx.conf:ro
```

### Cleaning Up Volumes

```bash
# List all ClawAI volumes
docker volume ls | grep claw

# Remove all volumes (DESTRUCTIVE)
./scripts/claw.sh down && docker volume ls -q --filter name=claw_ | xargs -r docker volume rm

# Remove a specific volume
docker volume rm claw_pg-auth-data
```

---

## Hot Reload Matrix

| Change                | Action Required                                                   | Downtime |
| --------------------- | ----------------------------------------------------------------- | -------- |
| Source code (`src/`)  | Auto-detected by `node --watch` (backend) or Turbopack (frontend) | None     |
| Prisma schema         | Rebuild container (`prisma7 migrate deploy` runs in entrypoint)   | ~30s     |
| `package.json` deps   | Rebuild container (`docker compose up -d --build <service>`)      | ~60s     |
| Docker Compose config | `./scripts/claw.sh up -d` (recreate)                              | ~10s     |
| `.env` values         | Restart containers (`docker compose restart <service>`)           | ~5s      |
| Shared packages       | Rebuild shared package, then restart dependent services           | ~30s     |
| Nginx config          | Restart nginx (`docker compose restart nginx`)                    | ~2s      |
| Dockerfile changes    | Rebuild (`docker compose up -d --build <service>`)                | ~60s     |

### How Hot Reload Works

**Backend services** using Prisma (auth, chat, connector, routing, memory, file, ollama, image) run `docker-entrypoint.dev.sh` which executes `prisma7 migrate deploy` then starts the app with `node --watch`. Source file changes trigger automatic restart.

**A failed migration is never swallowed in dev.** Like `scripts/docker-entrypoint.prod.sh`, every `docker-entrypoint.dev.sh` retries `prisma7 migrate deploy` up to 10 times, 3 seconds apart (a bootstrap invariant, not a setting), then prints `[entrypoint] migrate deploy failed after 10 attempts — exiting` and exits 1, so the container restarts visibly instead of running on a stale schema. Read `docker logs <service>` for the Prisma error. `tools/__tests__/docker-entrypoint-migrate-fails-loud.test.mjs` fails if any entrypoint swallows it with `|| echo` or `|| true`.

**Backend services** without Prisma (audit, health, client-logs, server-logs) run `npm run dev` directly.

**Frontend** runs `npm run dev` with Next.js Turbopack, providing instant HMR (Hot Module Replacement) for React components, styles, and pages.

---

## Viewing Logs

```bash
# Follow logs for a specific service
./scripts/claw.sh logs chat-service

# `claw.sh logs` takes one service; for several, ask Docker for each
for c in claw-auth-service claw-chat-service-1 claw-routing-service; do docker logs --tail=50 "$c"; done

# Last 100 lines from a service
docker logs --tail=100 claw-ollama-service

# All service logs (very verbose)
./scripts/claw.sh logs

# View logs for infrastructure
./scripts/claw.sh logs rabbitmq
./scripts/claw.sh logs pg-auth

# Using docker directly
docker logs claw-chat-service-1 --tail=50 -f
```

---

## Rebuilding Containers

```bash
# Rebuild one service and recreate it
./scripts/claw.sh service:rebuild auth-service

# Rebuild and recreate all services (claw.sh has no no-cache option)
./scripts/claw.sh services:rebuild

# Force recreate without rebuild (useful for env changes)
./scripts/claw.sh service:recreate auth-service
```

---

## Network Topology

The containers below are connected to the `claw-network` bridge network. Services communicate using Docker DNS hostnames that match the service name in `docker/docker-compose.dev.services.yml` / `docker/docker-compose.dev.databases.yml`:

```
claw-network (bridge)
  |
  +-- Infrastructure
  |     pg-auth:5432, pg-chat:5432, pg-connector:5432, pg-routing:5432
  |     pg-memory:5432, pg-files:5432, pg-ollama:5432, pg-images:5432
  |     pg-file-generations:5432, pg-workspace:5432, pg-agent:5432
  |     pg-research:5432, pg-llamacpp:5432, pg-payments:5432
  |     pg-threads:5432, pg-thread-generation:5432, pg-plugin:5432, pg-live:5432
  |     pg-incident:5432 (production: only with CLAW_INCIDENT_SERVICE=true)
  |     mongodb:27017, redis:6379, rabbitmq:5672
  |     ollama:11434
  |
  +-- Backend Services
  |     auth-service:4001, chat-service:4002, connector-service:4003
  |     routing-service:4004, memory-service:4005, file-service:4006
  |     audit-service:4007, ollama-service:4008, health-service:4009
  |     client-logs-service:4010, server-logs-service:4011
  |     image-service:4012, file-generation-service:4013
  |     workspace-service:4014, agent-service:4015, research-service:4016
  |     llamacpp-service:4017, payment-service:4018
  |     threads-service:4019, thread-generation-service:4020
  |     plugin-service:4021, live-service:4022
  |     incident-service:4024 (production: only with CLAW_INCIDENT_SERVICE=true)
  |
  +-- Proxy + Frontend
        nginx:80 (host 4000), frontend:3000

claw-convert-link (internal: no internet, no host address)
  |
  +-- convert-worker:4023, file-service
```

Nginx resolves service hostnames using Docker's internal DNS (`127.0.0.11`) with 5s TTL, allowing it to survive service restarts without becoming stale.

Inter-service HTTP calls use the `*_SERVICE_URL` environment variables (e.g., `CONNECTOR_SERVICE_URL=http://connector-service:4003`).

Local and distributed nginx both expose payment webhooks, customer payments,
customer billing, and admin billing. Distributed deployments set
`CLAW_PAYMENT_ORIGIN`; neither configuration exposes `/api/v1/internal/payments`
or any other internal payment contract.

### Scraping sidecars (one network each, ADR-121 and ADR-292)

research-service's fetch escalation chain can use three optional sidecars,
each behind its own compose profile in `docker-compose.{dev,prod}.services.yml`:
`crawl4ai` (2 GB cap), `flaresolverr` (~1.5 GB) and `firecrawl` (API + Playwright
service + private Redis/RabbitMQ/Postgres, 4.6 GB of caps). `CLAW_SCRAPER_PROFILES`
in `.env` (e.g. `crawl4ai,flaresolverr`) decides which exist; `scripts/claw.sh`
adds them to `COMPOSE_PROFILES`, and `down`/`status` always include all three.
They publish no port and have no nginx route. Each page-loading sidecar sits only
on its own network (`scraper-crawl4ai` 10.213.80.0/24, `scraper-flaresolverr`
10.213.81.0/24, `scraper-firecrawl` 10.213.82.0/24 for `firecrawl-api` and
`firecrawl-playwright`; Docker names `claw-scraper-*`), each `internal`: no route to the
internet, the host, cloud metadata or another sidecar. Only research-service joins all
of them (2026-12-12; they used to share one network, `claw-scrapers-internal`, which compose no
longer defines: on a host that ran it, `docker network rm claw-scrapers-internal` once
after the deploy). Firecrawl's Redis, RabbitMQ and Postgres sit only on a
second internal network, `firecrawl-data` (`claw-firecrawl-data`), shared with
`firecrawl-api` and nothing else, so no other sidecar can reach them. Their one way
out is `scraper-egress` (always started since 2026-12-12: the headless browser needs it
too), which connects only to public addresses on ports 80 and 443 and relays their DNS.
research-service is the one application container on those networks.

`research-browser` (`claw-research-browser`, ADR-292) is research-service's headless Chromium, in its own
container from the `claw-research-service` image (`node dist/browser-server.main.js`): no `env_file`, no secret,
no published port, `cap_drop: ALL`, a `noexec` tmpfs, one variable (`HEADLESS_EGRESS_PROXY`) and one internal
network, `research-browser-link` (`claw-research-browser-link`, 10.213.83.0/24), shared with research-service and
`scraper-egress` only. Limits: `cpus: 1`, `mem_limit: 2g` with `memswap_limit: 2g` (no swap) and `oom_score_adj: 500`, `pids_limit: 512` (in both compose files, pinned by
`egress-isolation-network.test.mjs`); the opt-in scraper sidecars (`crawl4ai`, `flaresolverr`, `firecrawl-*`) have a memory
limit (only `firecrawl-api` and `firecrawl-playwright` also have `cpus`), and run only when `CLAW_SCRAPER_PROFILES` names them (empty by default). Health: a TCP connect to its port 3300. Proof:
`node --env-file=.env scripts/qa/headless-browser-isolation-proof.mjs` (dev stack up). A running
sidecar is still unused until its tier is enabled DB-level
(`PATCH /api/v1/research/fetch-strategies/<KIND>`); see
`skills/add-a-fetch-strategy.md`. `crawl4ai` also needs `CRAWL4AI_API_TOKEN`
in `.env`: without it Crawl4AI 0.9.x binds only its own loopback, so
research-service gets `ECONNREFUSED` while the healthcheck (which curls
`localhost` inside the container) still reports healthy.

Memory guard of `research-browser` (2026-12-18): a probe run had taken it from 290 MiB to its `mem_limit: 2g`, because
Chromium keeps its memory while it runs. The container now runs a supervisor that restarts Chromium on request (control
port 3301, internal, not published, no compose change) and when it dies. research-service asks after
`research.headless.recycleAfterPages` pages (default 40) or when Chromium's process tree passes
`research.headless.recycleRssMb` (default 1200 MB); both are admin settings. `docker restart claw-research-browser` is the
manual restart and loses nothing (each page has its own context).

Memory bounds of `crawl4ai` (2026-12-18): on production one pooled Chromium reached about 3.2 GB after roughly 530 probes
(host load 40, IO wait 69%) and `docker restart claw-crawl4ai` brought it back to 825 MiB. The server's own janitor only
closes idle browsers, so a busy sidecar never trimmed. Two bounds now apply: `mem_limit: 2g` (and `shm_size: 512m`) in both
compose files, so a leak hits the container cap before it swaps the host, and `infra/crawl4ai/config.yml`, a read-only
bind mount over the image's `/app/config.yml` (upstream file, only the pool numbers changed: `pool.max_pages` 8,
`pool.idle_ttl_sec` 60, `pool.max_pages_before_recycle` 30, `memory_threshold_percent` 75). The threshold is measured
against the container cgroup (`memory.current / memory.max`), so it follows `mem_limit`, not the host; it only refuses to
start a new browser and speeds the janitor, it never kills a running one. The infra numbers are bootstrap values for a
third-party image (rule 76), not registry settings. `infra/crawl4ai` is in `CONFIG_DIR_SERVICES`, so a change recreates
the container on deploy. Re-diff the file against the image's `/app/config.yml` when `crawl4ai` is upgraded.

Address order of `crawl4ai` (2026-12-25): `infra/crawl4ai/gai.conf`, mounted read-only over `/etc/gai.conf`, puts IPv4
first. Before: on its internal network glibc put IPv6 first, crawl4ai pinned that address, `scraper-egress` has no IPv6
route, and every site with both address types failed. After: the IPv4 address is pinned. The private-address refusal is
unchanged: crawl4ai still checks every address of a name, IPv6 included. A site with only IPv6 addresses still cannot be
opened. The other sidecars hand the proxy a name, so they need no such file.

Firecrawl's limits (2026-12-22). Restarting `firecrawl-api` on production once starved the host for about 30 minutes: it was
allowed 8 GB plus 8 GB of swap on a 16 GB host, and its harness starts every worker process at once. Now:

| Container              | Memory (no swap) | Other limits                                                                                           |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------ |
| `firecrawl-api`        | 2g               | `cpus: 2`, `oom_score_adj: 500`, `NODE_OPTIONS` 512 MB heap per process, `NUQ_WORKER_COUNT: 2` (was 5) |
| `firecrawl-playwright` | 1536m            | `cpus: 1`, `oom_score_adj: 500`, `pids_limit: 512`, 2 pages at a time (was 4), 256 MB tmpfs            |
| `firecrawl-redis`      | 128m             |                                                                                                        |
| `firecrawl-rabbitmq`   | 512m             |                                                                                                        |
| `firecrawl-postgres`   | 512m             |                                                                                                        |

Local proof with these values: 12 page reads, 6 at a time, peaked at 722 MiB (API) and 614 MiB (browser). A page that
allocates forever hit the browser cap, the kernel killed that one renderer, and the next page was served in 0.3 s with no
restart. The browser image never relaunches a Chromium that died (every page then answers 500 for good), so its
healthcheck stops the container on a 503 from `/health` and `restart: unless-stopped` starts it with a new browser: a
killed Chromium was replaced in about a minute. `init: true` is needed for that, because a stop signal sent to a Node
process that is process 1 is ignored. Pinned by `tools/__tests__/firecrawl-limits.test.mjs`.

The API can freeze too (2026-12-22, production, the first hour it was on). It is one Node process, and its Markdown
converter runs on that process: one 17 MB sitemap kept it at full CPU for 17 minutes while every other read timed out.
Two fixes: research-service asks for `rawHtml` only (the same file then answers in 15 s and `/` never waits more than
11 ms), and the healthcheck kills the frozen process after six misses in a row, about 4 minutes. It uses SIGKILL on
every process but the first, because the harness answers a stop signal by waiting for the frozen one for ever.

One page cannot fill `crawl4ai` any more (2026-12-18, second fix). The first fix still left it at 1.95 of 2 GiB with host load 19:
one 163-second-old `chrome-headless` renderer held 1.89 GB, so the problem was a single heavy page, not slow growth, and with
swap available the cgroup thrashed at the cap instead of killing anything. Now (a) `crawl4ai` and `research-browser` have
`memswap_limit` equal to `mem_limit` (2g, no swap) and `oom_score_adj: 500`, so the kernel kills the biggest Chromium at the cap
at once and picks these containers before the databases; (b) research-service's `/crawl` body sets `memory_saving_mode: true`
and `text_mode: true`, which gives each renderer a 512 MB V8 heap cap. The flag has to travel in the body because `/crawl`
builds its browser from the request and refuses `extra_args` there, so the `extra_args` in `infra/crawl4ai/config.yml` (which
also carries `--js-flags=--max-old-space-size=512`) only reach the permanent browser and `/md`, `/html`. Local proof with
`--memory 2g --memory-swap 2g` and a page that allocates arrays forever: without the flag the page died in 2 s at 1.99 GiB
(kernel OOM kill of that renderer, crawl returned `success:false`, `/health` stayed 200, the next crawl worked); with the flag
it failed in under 1 s at a 563 MiB peak.

### Video downloader (`video-downloader`, network `claw-downloader-link`)

yt-dlp for live-service (Live links, the Highlight probe, links pasted in chat)
runs in its own container from the `claw-live-service` image: no `env_file`, no
certificate, no data volume, only a scratch volume. Its one network is internal
and holds only it and live-service, whose egress proxy (alias `live-egress`) is
its way to the internet. live-service finds it through `YTDLP_RUNNER_URL`; if it
is down, link reads fail (there is no fallback inside live-service). The
Highlight worker keeps its own yt-dlp in its own isolated container.

Proof of these boundaries, local only:
`docker build --build-arg NODE_VERSION=$(cat .nvmrc) -f apps/claw-live-service/Dockerfile -t claw-egress-proof . && node scripts/qa/egress-isolation-proof.mjs`.

---

### File conversion worker (`convert-worker`, network `claw-convert-link`)

Opens users' files with ffmpeg, qpdf, poppler, tesseract, 7-Zip and others, away from everything of value: no
`env_file`, no secret, no volume, no published port, a read-only root with a 512 MB `/tmp`, 2 CPUs, 2 GB of memory
without swap and 256 processes. Its one network is internal, has no address on the host, and holds only it and
file-service, which finds it through `CONVERT_WORKER_URL`. Development runs the same service with its source mounted.
Limits, health and rollout: [service-guide-convert-worker](../04-backend/service-guide-convert-worker.md).

---

### Native tools inside service images (ffmpeg, multimodal batch 7)

`claw-file-service` installs Debian's `ffmpeg` (which provides `ffprobe`) in
BOTH `Dockerfile.dev` and the `Dockerfile` runner stage, with a build-time
`ffmpeg -version && ffprobe -version` check so a missing binary fails the
build rather than the first video upload. It is used for video probe,
audio-track extraction, the thumbnail and on-demand frames — always through
`common/utilities/media-process.utility.ts` (argument arrays, `shell: false`,
SIGKILL budget, protocol/format whitelists, per-job temp dir under
`os.tmpdir()`, removed in `finally`). No env var: the binaries are on `PATH`.
Adding it grows the image by roughly 100 MB of shared libraries. An old
container reports `TOOL_UNAVAILABLE` on every video until it is **rebuilt**
(a restart keeps the old image). Verify:

```bash
docker exec claw-file-service sh -c "ffmpeg -version | head -1; ffprobe -version | head -1"
```

### Production images (ADR-246)

Every `apps/*/Dockerfile` follows [rules/72](../../rules/72-production-images-install-from-the-lockfile.md).
`Dockerfile.dev` files are separate and unchanged.

| Stage       | What it does                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------- |
| `base`      | `node:${NODE_VERSION}-bookworm-slim` (from `.nvmrc`, ADR-330) plus the Node version guard    |
| `manifests` | Root `package.json`, `package-lock.json`, `.npmrc`, and the `package.json` of each workspace |
| `deps`      | `npm ci` for this service and its shared packages, development tools included                |
| `prod-deps` | `npm ci --omit=dev` for the same workspaces, plus Prisma's migration engine                  |
| `builder`   | Deletes any host `dist/`, compiles the shared packages and the service                       |
| `runner`    | `apt-get upgrade`, removes npm, copies `dist/` and `prod-deps`, checks every import resolves |

The frontend has `base`, `deps`, `builder` and `runner`, and ships the Next.js standalone output.

Working inside a production container:

- There is **no `npm` or `npx`**. From `/app`, use `./node_modules/.bin/prisma7 migrate status`.
- A build that stops at `verify-runtime-imports: the runtime image cannot resolve` names a package that is only a
  development dependency. Add it to `dependencies` of the workspace that imports it and update the lockfile.
- `npm ci` failing with "can only install packages when your package.json and package-lock.json are in sync"
  means a manifest changed without the lockfile. Run `npm install` at the repository root and commit both.
- A new shared package: add its manifest `COPY` to `manifests` and a `--workspace=packages/<name>` line to both
  `npm ci` commands, as well as the build line.
- Every image defaults to a non-root user. Production compose starts only `file-service` and `llamacpp-service`
  with `user: '0:0'`; their entrypoints repair the volume's ownership and drop to `nestjs` with `runuser`.
  Started by hand without root, they stop with a message when the volume is not writable.
- The npm downloads are cached in the BuildKit cache mount `claw-npm`, shared by all images. `docker builder
prune` empties it; the next build downloads again.

### Published service ports (production)

In `docker/docker-compose.prod.services.yml` every backend service port (4001-4022, and 4024 while `CLAW_INCIDENT_SERVICE=true`) is published on `127.0.0.1` only (`'127.0.0.1:4003:4003'`), and `convert-worker` (4023) is not published at all, so the internet cannot reach an internal route such as `/api/v1/internal/*`. Services reach each other by container name on the Docker network, health checks run inside the container, and nginx proxies by container name, so nothing needs the host port. Only nginx (80, 443, 4000) and the frontend (3000) stay public. Host-side tools (`curl`, Playwright, smoke scripts) still work on the server itself; from another machine use an SSH tunnel. The dev compose files are unchanged. In production a placeholder `INTER_SERVICE_AUTH_TOKEN` (anything containing `change-me`) now stops the service at boot.

## Resource Requirements

### Minimum Development Requirements

| Resource | Minimum | Recommended |
| -------- | ------- | ----------- |
| RAM      | 12 GB   | 16 GB       |
| CPU      | 4 cores | 8 cores     |
| Disk     | 20 GB   | 40 GB       |

### Per-Component Estimates

| Component                                                | RAM Usage | Disk Usage |
| -------------------------------------------------------- | --------- | ---------- |
| 13 PostgreSQL (idle)                                     | ~1.8 GB   | ~500 MB    |
| MongoDB                                                  | ~300 MB   | ~100 MB    |
| Redis                                                    | ~50 MB    | ~10 MB     |
| RabbitMQ                                                 | ~200 MB   | ~50 MB     |
| Ollama (5 models)                                        | ~2-6 GB   | ~10 GB     |
| <!-- count:services -->23<!-- /count --> NestJS services | ~2.6 GB   | ~500 MB    |
| Nginx                                                    | ~10 MB    | ~5 MB      |
| Next.js frontend                                         | ~500 MB   | ~300 MB    |

Ollama is the largest consumer. Model sizes: gemma3:4b (3.3 GB), llama3.2:3b (2.0 GB), phi3:mini (2.2 GB), gemma2:2b (1.6 GB), tinyllama (637 MB). Models are pulled on first startup and cached in the `ollama-data` volume.

---

## Common Docker Issues and Solutions

### Port Conflicts

**Symptom**: `Bind for 0.0.0.0:XXXX failed: port is already allocated`

**Solution**: Check what is using the port and either stop it or change the port in `.env`:

```bash
# Find process using a port (Linux/macOS)
lsof -i :4001

# Windows
netstat -ano | findstr :4001
```

### Container Restart Loop

**Symptom**: A service container keeps restarting (status shows `Restarting`).

**Solution**:

1. Check logs: `docker logs claw-<service> --tail=100`
2. Common causes: database not ready, missing env vars, Prisma migration failure
3. Ensure infrastructure is healthy: `./scripts/claw.sh status`
4. Try rebuilding: `./scripts/claw.sh service:rebuild <service>`

### Health Check Failures

**Symptom**: Nginx or dependent services fail to start because upstream services are unhealthy.

**Solution**:

1. Check which services are unhealthy: `./scripts/claw.sh status`
2. Inspect health check output: `docker inspect --format='{{json .State.Health}}' claw-auth-service`
3. Start period is 45s for services; wait for initial startup to complete

### Ollama Model Pull Timeout

**Symptom**: Ollama container stays unhealthy for a long time on first run.

**Solution**: This is expected on first startup. The 5 models total ~10 GB and may take 10-30 minutes to download. Monitor progress:

```bash
docker logs claw-ollama -f
```

### Database Volume Corruption

**Symptom**: PostgreSQL container fails with "database system was not properly shut down".

**Solution**:

```bash
# Stop the container
docker stop claw-pg-auth
docker rm claw-pg-auth

# Remove the volume
docker volume rm claw_pg-auth-data

# Restart (will recreate from scratch; run prisma7 migrate)
./scripts/claw.sh db:up
docker restart claw-auth-service
```

### Out of Disk Space

**Symptom**: Containers fail to start or build, Docker daemon errors.

**Solution (development machine)**:

```bash
# Check Docker disk usage
docker system df

# Remove dangling images and bound the build cache
docker image prune -f
docker builder prune --all --force --max-used-space 10GB
```

**Production**: never run `docker system prune` (with or without `-a`) or `docker volume prune`; they can
remove database volumes and the `:claw-rollback` images. The deployer already removes dangling images and bounds
the build cache after every deployment and logs the disk use; see
[runbook-production-disk-cleanup.md](../11-runbooks/runbook-production-disk-cleanup.md).

### Shared Package Changes Not Reflected

**Symptom**: A service does not pick up changes made in `packages/shared-*`.

**Solution**: Shared packages are copied at build time, not mounted. Rebuild the affected service:

```bash
./scripts/claw.sh service:rebuild <service>
```

### `Nest can't resolve dependencies of ... RabbitMQService`

**Cause**: A consumer injects `RabbitMQService`, but the service's `AppModule`
does not configure `RabbitMQModule.forRootAsync`. Add the root module using the
service's `RABBITMQ_URL` from `.env`; the variable is shared across services and
is already declared in `.env.example`.

### `ERR_MODULE_NOT_FOUND` for `packages/shared-*/dist/<file>` (no `.js` extension)

**Symptom**: A dev container crashes at boot with
`Cannot find module '/app/packages/shared-<x>/dist/<file>' imported from
/app/packages/shared-<x>/dist/index.js`, while prod and CI are fine.

If `npm run build` reports `Cannot find module '@claw/shared-<x>'` inside a
service image instead, check that the workspace is declared in the service
`package.json` and built in both of that service's Dockerfiles.

**Cause**: Root `.dockerignore` copies the host's `packages/*/dist` into the
image on purpose, and that service's `Dockerfile.dev` never runs
`npm run build` for `shared-<x>`. The container is running whatever stale dist
the host had — here one emitted before `tsc-alias -f` added `.js` extensions,
which ESM refuses to resolve. Rebuilding the image without fixing the Dockerfile
copies the same stale dist again.

**Fix**: add `RUN cd packages/shared-<x> && npm run build` to that service's
`Dockerfile.dev` (and `Dockerfile` if missing), then the full
stop → rm → rmi → `service:rebuild` cycle.
`tools/__tests__/dockerfile-shared-package-completeness.test.mjs` fails on the
gap; see [rule 14 §6](../../rules/14-shared-packages.md) and
[add-a-shared-package-to-a-service](../../skills/add-a-shared-package-to-a-service.md).
Hit 2026-09-02 on payment-service; nine `Dockerfile.dev` files had the gap.

**After pulling that fix:** `claw.sh up` reuses existing images, so the nine
stale dev images stay stale until rebuilt. One invocation, safe in parallel:

```bash
./scripts/claw.sh service:rebuild audit-service connector-service file-service llamacpp-service memory-service ollama-service payment-service routing-service server-logs-service
```

### A dev container compiling new source against an OLD build config

**Symptom**: one service is `unhealthy` for days while everything else is fine.
Its log ends in `nodemon app crashed`, and above that a wall of `TS2307: Cannot
find module '../../../common/enums/…'` on imports that plainly exist, often
mixed with `TS2834: Relative import paths need explicit file extensions … when
'--moduleResolution' is 'node16'`. `git log` shows nobody touched those files.

**Cause**: the dev compose mounted `src`, `package.json` and `prisma` — and not
`tsconfig.json`, `tsconfig.build.json` or `tools/`. So a dev container
recompiles today's source using the **build config baked into its image**. When
the repo moved every workspace to `moduleResolution: "bundler"`, services whose
images were rebuilt afterwards picked it up and services whose images were not
kept compiling `bundler`-style extensionless imports under `Node16`, where they
are illegal. The same gap hides a second failure one step later: `Cannot find
module '/app/tools/typescript/copy-generated-prisma.mjs'`, a build script added
after the image was built.

Confirm it in one command — the container's config, not the host's:

```bash
docker exec claw-<name> sh -c "grep moduleResolution /app/apps/claw-<name>/tsconfig.json"
docker exec claw-<name> sh -c "ls /app/tools/typescript/"
```

If that disagrees with the file on the host, this is it.

**Fix**: `docker/docker-compose.dev.services.yml` now mounts
`tsconfig.json`, `tsconfig.build.json` and `../tools` read-only into every
service, so the build config and the build scripts come from the working tree
like the source does. Recreating the container is enough — no rebuild:

```bash
./scripts/claw.sh service:recreate <name>
```

Hit 2026-09-10: research-service had been down 22 hours and ollama-service and
llamacpp-service were down with the same cause, all three on `1.63.0` images.
`/research/*` returned 502 the whole time, which silently disabled every web
search and fetch in chat. **A crash-looping dev container is a config-drift
suspect before it is a code suspect** — check the container's config against the
host's before reading the source.

### Root `overrides` must equal the workspace pin (react-hook-form, 2026-10-03)

A dependency pinned in `overrides` (root `package.json`) at a different version than the workspace that uses it (`react-hook-form` 7.88.0 vs 7.89.0) leaves a stale nested copy in `package-lock.json` (`apps/claw-frontend/node_modules/react-hook-form`). The dev image then has the package only under the app, so a hoisted dependency such as `@hookform/resolvers` fails with `Can't resolve 'react-hook-form'` and `/login` returns 500. Keep the override and the workspace pin identical and delete the nested lock entry. Never fix it with a symlink inside the container.

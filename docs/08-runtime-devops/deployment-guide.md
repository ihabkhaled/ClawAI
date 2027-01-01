# Deployment Guide

> Dev vs prod setup, SSL, scaling considerations, monitoring, and backup.

---

## 1. Development Setup

### Prerequisites

| Software       | Version | Purpose                  |
| -------------- | ------- | ------------------------ |
| Node.js        | >= 20   | Running services locally |
| Docker         | >= 24   | Container runtime        |
| Docker Compose | >= 2    | Container orchestration  |
| Git            | >= 2.40 | Version control          |

### Quick Start (Docker)

```bash
# 1. Clone the repository
git clone <repo-url> && cd Claw

# 2. Copy environment config
cp .env.example .env
# Edit .env with your values

# 3. Start everything
./scripts/claw.sh up -d

# 4. Wait for services to be healthy (~2-5 minutes first run)
./scripts/claw.sh status

# 5. Access the application
# Frontend: http://localhost:3000
# API (via nginx): http://localhost:4000
# RabbitMQ Management: http://localhost:15672
```

### Quick Start (Install Scripts)

```bash
# Linux/macOS
./scripts/install.sh

# Windows PowerShell
.\scripts\install.ps1
```

The install scripts:

1. Check prerequisites (Node.js, Docker, Docker Compose)
2. Install npm dependencies
3. Generate a `.env` file with default values
4. Build shared packages
5. Start Docker containers
6. Wait for health checks

### First-Run Considerations

- Ollama model downloads take 10-30 minutes (~10 GB total)
- PostgreSQL databases are created automatically
- Prisma migrations run on container startup
- Seed data (admin user, default policies) is applied on first startup

---

## 2. Production Setup

### Using Production Compose

```bash
# The only supported way: claw.sh stitches the split prod compose files
# (docker/docker-compose.prod.{databases,services,ollama}.yml) and the GPU overlay
./scripts/claw.sh --prod up
```

### Key Differences from Dev

| Aspect         | Development          | Production             |
| -------------- | -------------------- | ---------------------- |
| Dockerfile     | `Dockerfile.dev`     | `Dockerfile`           |
| Source mounts  | Yes (hot reload)     | No (baked into image)  |
| Dependencies   | All (dev + prod)     | Production only        |
| Next.js        | Turbopack dev server | Optimized static build |
| Port exposure  | All ports to host    | Only nginx (4000)      |
| Restart policy | `unless-stopped`     | `always`               |
| NODE_ENV       | `development`        | `production`           |
| Source maps    | Enabled              | Disabled               |

### Production Environment Variables

Critical variables to configure for production:

```bash
# Security (MUST change from defaults)
JWT_SECRET=<random-64-char-hex>
ENCRYPTION_KEY=<random-64-char-hex>
ADMIN_PASSWORD=<strong-password>

# Database passwords (MUST change from defaults)
PG_AUTH_PASSWORD=<strong-password>
PG_CHAT_PASSWORD=<strong-password>
# ... (all 13 PostgreSQL instances)
MONGO_PASSWORD=<strong-password>
RABBITMQ_DEFAULT_PASS=<strong-password>

# CORS (restrict to your domain)
CORS_ORIGINS=https://your-domain.com

# Frontend URL
NEXT_PUBLIC_API_URL=https://your-domain.com/api/v1
NEXT_PUBLIC_APP_URL=https://your-domain.com
```

---

## 3. SSL/TLS Configuration

For production, add SSL termination at the Nginx layer:

### Option A: SSL in Nginx

Add to `infra/nginx/nginx.conf`:

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;

    ssl_certificate /etc/nginx/ssl/fullchain.pem;
    ssl_certificate_key /etc/nginx/ssl/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    # ... existing location blocks
}

server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$host$request_uri;
}
```

Mount certificates in Docker Compose:

```yaml
volumes:
  - ./ssl/fullchain.pem:/etc/nginx/ssl/fullchain.pem:ro
  - ./ssl/privkey.pem:/etc/nginx/ssl/privkey.pem:ro
```

### Option B: Reverse Proxy (Recommended)

Use Cloudflare, AWS ALB, or Traefik in front of Nginx for SSL termination. This simplifies certificate management and provides DDoS protection.

---

## 4. Scaling Considerations

### Horizontal Scaling

Only `chat-service` can run as several replicas: it has no `container_name` and
no published host port in `docker/docker-compose.prod.services.yml`, and its
stream bus and Stop broadcast live in Redis. Every other service fixes a
`container_name`, so Docker refuses to scale it. Set the replica count in `.env`
and recreate the service:

```bash
# .env: CHAT_SERVICE_REPLICAS=4
./scripts/claw.sh --prod service:recreate chat-service
```

nginx reaches the replicas through the `chat-service` network alias and
re-resolves it per request, so no upstream block is needed. The block below is
only the general nginx pattern for a fixed set of named backends:

Update Nginx to load-balance:

```nginx
upstream chat-backend {
    server chat-service-1:4002;
    server chat-service-2:4002;
    server chat-service-3:4002;
}
```

### Vertical Scaling

For Ollama, increasing GPU memory allows larger models. Check model requirements against available VRAM.

### Database Scaling

- PostgreSQL: Consider connection pooling (PgBouncer) for high-traffic services
- MongoDB: Enable replica sets for audit/log durability
- Redis: Redis Cluster for high-availability caching

---

## 5. Monitoring

### Health Checks

The health service (port 4009) aggregates health from all services:

```bash
curl http://localhost:4000/api/v1/health
```

Returns status for each service (HEALTHY, DEGRADED, UNHEALTHY) with response times.

### Container Monitoring

```bash
# Check all container statuses
./scripts/claw.sh status

# Resource usage
docker stats

# Specific service health
docker inspect --format='{{json .State.Health}}' claw-chat-service
```

### Log Monitoring

Services emit structured JSON logs (Pino):

```bash
# Follow service logs
docker compose logs -f chat-service

# Last 100 lines
docker compose logs --tail=100 routing-service
```

The server-logs-service (port 4011) stores backend logs in MongoDB with 30-day TTL, accessible via the frontend Logs page.

---

## 6. Backup Strategy

### Database Backups

```bash
# PostgreSQL backup (single database)
docker exec claw-pg-chat pg_dump -U claw claw_chat > backup_chat_$(date +%Y%m%d).sql

# PostgreSQL backup (all databases)
for db in auth chat connector routing memory files ollama images file-generations; do
  docker exec claw-pg-${db} pg_dump -U claw claw_${db} > backup_${db}_$(date +%Y%m%d).sql
done

# MongoDB backup
docker exec claw-mongodb mongodump --out /tmp/backup
docker cp claw-mongodb:/tmp/backup ./mongo_backup_$(date +%Y%m%d)

# Redis backup (if persistence enabled)
docker exec claw-redis redis-cli BGSAVE
docker cp claw-redis:/data/dump.rdb ./redis_backup_$(date +%Y%m%d).rdb
```

### Restore

```bash
# PostgreSQL restore
docker exec -i claw-pg-chat psql -U claw claw_chat < backup_chat_20260411.sql

# MongoDB restore
docker cp ./mongo_backup claw-mongodb:/tmp/restore
docker exec claw-mongodb mongorestore /tmp/restore
```

### Volume Backups

```bash
# Backup a Docker volume
docker run --rm -v claw_pg-chat-data:/data -v $(pwd):/backup alpine tar czf /backup/pg-chat-data.tar.gz -C /data .

# Restore a Docker volume
docker run --rm -v claw_pg-chat-data:/data -v $(pwd):/backup alpine tar xzf /backup/pg-chat-data.tar.gz -C /data
```

### Ollama Models

Ollama models are stored in the `ollama-data` volume. Back up this volume or rely on re-pulling from the registry (models are public).

---

## 7. Maintenance Tasks

### Database Migrations

**Old Prisma 7 migrations** (`apps/<service>/deprecated-prisma7-migrations/`) are reference only: never run, edit or add
to them. An installation older than release `v1.367.4` must start that release once first
([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

Prisma migrations run automatically on container startup. For manual migrations (a production image has no
`npm` or `npx`, [ADR-246](../13-adr/adr-246-production-images-install-from-the-lockfile.md); the working
directory is `/app`). chat-service has no fixed container name, so its replicas are `claw-chat-service-1`, `-2` and so on:

```bash
docker exec claw-chat-service-1 node tools/prisma/migrate-service.mjs
```

### Log Rotation

- MongoDB logs: 30-day TTL index automatically deletes old entries
- Docker container logs: Configure Docker daemon log driver with max-size/max-file

### Volume Cleanup

```bash
# Remove unused volumes
docker volume prune

# Remove all ClawAI volumes (DESTRUCTIVE)
./scripts/claw.sh down && docker volume ls -q --filter name=claw_ | xargs -r docker volume rm
```

## Image-only containers (2026-09-20)

The production deploy plans two kinds of container:

| Kind                         | Example                | How it deploys                                             |
| ---------------------------- | ---------------------- | ---------------------------------------------------------- |
| Built from a workspace       | `chat-service`         | image built, then `up -d --no-deps --no-build`             |
| Built from a published image | `log-shipper` (Vector) | never built; `up -d --no-deps --no-build --force-recreate` |

An image-only container is associated with its bind-mounted config through
`CONFIG_DIR_SERVICES` in `scripts/deploy-prod.sh`. Editing a file under a
mapped directory plans that container; a recreate is used rather than a restart
so the bind mount re-resolves.

Before 2026-09-20 such a container was filtered out of the plan entirely, so
its config changes never reached production and the run still said
"Deployment successful".

## Profiled services (2026-09-25)

A compose service with a `profiles:` entry exists on a host only when one of
its profiles is live there. `scripts/deploy-prod.sh` resolves the live set
exactly the way `scripts/claw.sh` does, from the production `.env`:

| Profile                                 | Live when                                       |
| --------------------------------------- | ----------------------------------------------- |
| `local-ai`                              | `CLAW_LOCAL_AI=true` (env override > `.env`)    |
| `crawl4ai`, `flaresolverr`, `firecrawl` | named in `CLAW_SCRAPER_PROFILES` (env > `.env`) |

A profiled service whose profiles are all off is dropped from the catalogue
before any plan is made, so it is never built, created, recreated, health-waited
on or verified — on a broad-impact or first deployment too. The live set is
exported as `COMPOSE_PROFILES`, and the run logs `active compose profiles: …`.
The removed-service report reads the full catalogue, so a switched-off service
is never reported as removed.

**Incident, 2026-09-25.** The parser only recognised `local-ai`; every other
profile read as "always on", and the image-only branch ran before the profile
check. The first deploy after the scraper sidecars shipped (ADR-121) therefore
started all seven sidecar containers on production, Firecrawl crash-looped,
verification failed and the release stayed on the previous SHA. The fix and
its regression tests: `parse_compose_services` keeps every profile,
`service_profiles_active` gates the catalogue before the image-only branch,
`tools/__tests__/deploy-prod.test.mjs` runs the real functions on a fixture,
and `tools/__tests__/deploy-prod-e2e.sh` asserts every sidecar stays out with
its profile off and exactly the named one deploys with it on (against the old
script the rehearsal fails 19 assertions).

To add a new profiled service: give it a profile, and if it is not `local-ai`,
add the profile name to BOTH the `CLAW_SCRAPER_PROFILES` validation in
`scripts/claw.sh` and `resolve_active_profiles` in `scripts/deploy-prod.sh`.

## An optional service: incident-service (2026-12-23)

`incident-service` and `pg-incident` sit behind the compose profile `incident`, on only while the production `.env` has
`CLAW_INCIDENT_SERVICE=true` (its own switch, not an entry of `CLAW_SCRAPER_PROFILES`). Off, a deploy does not build or
recreate it and the preflight asks for none of its values. Its database password is `${PG_INCIDENT_PASSWORD:-}`, not `:?`:
compose interpolates every file before it applies profiles, so a required variable would stop every deploy of a host that
does not run the service. On, with no container yet, `plan_pending_incident_service` adds it (and health-service) to the next
deployment, a redeploy of the recorded SHA included, and the preflight enforces the manifest as for any service. Steps:
[runbook-incident-service](../11-runbooks/runbook-incident-service.md).

## One image, several containers (2026-11-29)

A compose service may name the image it builds (`image:` beside `build:`). Two
services that build the same Dockerfile into the same named image are ONE image
run as several containers. The first such group is Highlight Studio's: `live-service`
(`LIVE_ROLE=api`), `highlight-worker` (`LIVE_ROLE=highlight-worker`) and the worker's
sidecars `highlight-db-relay` and `highlight-egress` (their own command), plus
`video-downloader` (live-service's yt-dlp) and `scraper-egress` (always on since 2026-12-12), all
built from `apps/claw-live-service/Dockerfile` into `claw-live-service`. `research-service` and `research-browser`
(its headless Chromium, ADR-292) are the second such group: one `claw-research-service` image, two containers.
**First deploy of ADR-292:** the sidecars change networks and are recreated (a brief gap; research-service falls to
the built-in tiers and reports `degraded`); afterwards run `docker network rm claw-scrapers-internal` once (empty,
no longer in compose). The upload scanner `highlight-clamav` is
an image-only service (the pinned official ClamAV image) and the one image-only service the deployer does NOT leave
for last: `ensure_highlight_scanner` creates it (force-recreate when `infra/clamav` or the compose file changed,
`--no-recreate` when only the worker's code moved) and waits for it to be healthy, bounded by
`CLAW_DEPLOY_HEALTH_TIMEOUT`, BEFORE any application container is recreated. A scanner that does not come up fails the
deployment there (`the upload scanner (highlight-clamav) did not become healthy`) with no application container
touched and the recorded SHA unchanged; a scanner-only change recreates it once and nothing else. Nothing is done by
hand for it any more (runbook, "Upload scanner")
([runbook-highlight-worker](../11-runbooks/runbook-highlight-worker.md)).

**Cross-service release order (enforced, ADR-262, ADR-264).** live-service, plugin-service and workspace-service call
file-service's `POST /api/v1/internal/files/scan` for every byte they accept (a missing route or a refusing file-service is a
503 for the user), and file-service refuses to boot in production with `CLAMAV_ENABLED=false`. They are single-replica
services recreated together in one `compose up --no-deps`, which never waits for a `depends_on`, so the deployer's
`ensure_file_service_first` recreates **file-service alone and waits for it to be healthy** (the same bounded wait) after the
scanner and BEFORE any other application container. A file-service that does not come up fails the deployment there
(`file-service did not become healthy`, `No caller was recreated`), the recorded SHA unchanged. A release without
file-service changes nothing. The preflight also pins `CLAMAV_ENABLED=true` in the production `.env`
(`scripts/prod-required-env.manifest`), and a release that carries the scanner or the worker ends with a **warning** (never a
failure) when the scanner's signatures are older than two days. The whole ordered rollout with its preconditions, the three
live-service migrations and what they lock, the post-deploy checks and the rollback are in the runbook, "Rollout of the
every-byte-scanned release" and "Rollback of the every-byte-scanned release".

**The conversion worker comes before file-service.** `ensure_convert_worker_first` recreates `convert-worker` alone and
waits for it, after the scanners and before `ensure_file_service_first`, because file-service is its only caller. A
worker that does not come up fails the deployment there (`file-service was not recreated`). A deployment runs the deployer
of the release before it, so the first release that carries the worker is still ordered the old way: file-service first,
the worker with the rest. That is safe too: file-service boots without the worker and answers 200 `degraded`, and a
worker that fails puts everything back. Rehearsed with the old deployer (`CLAW_NETWORK_REHEARSAL_DEPLOYER`) in
`tools/__tests__/deploy-prod-rollback-e2e.sh`.

**A deployment runs the deployer that was on disk when it started.** A new step in `scripts/deploy-prod.sh` therefore works from the
**next** release on. When a feature needs a new step, ship the script one release earlier; the file studio is such a case
([order](../11-runbooks/runbook-convert-worker.md#first-deploy)).

**Rows an older image cannot read.** Migrations are never reversed. A new enum value makes the previous image fail as soon as one row holds it,
whether the migration or the new code wrote that row. **So release the value first, alone, and the rows one release later** (expand, then
use): the image a failed deployment goes back to then reads them, with nothing to run. Push the second release only when the first is the
deployed one. For going back further, commit `scripts/rollback/<migration>.sql` beside such a migration
(`tools/__tests__/rollback-sql.test.mjs` requires it). It moves what the older image cannot read into a `rolled_back_<table>` table and
forgets the migration; the migration, run again by the next release, puts the rows back and drops that table. It must be safe to run
twice. The deployer never runs it: it names it, and a person runs it once the older image is up
([commands](../11-runbooks/runbook-convert-worker.md#rollback)). The files named after Prisma 7 migrations are only for a
database still on Prisma 7 ([Prisma 8 runbook](../11-runbooks/runbook-prisma-8-migration.md)).

**Networks are only ever added in a staged deployment.** Renaming a production network that is in use leaves services
down (2026-12-11), and compose 5.8 does not apply a change of a used network's options at all. The guard is
`tools/__tests__/compose-networks-are-append-only.test.mjs`; the rehearsal with real containers is
`node scripts/qa/compose-network-rollout-proof.mjs`. A rename needs a planned stop of every member. Production is Docker
29.7.1 (2026-12-14); its compose version is not recorded. Docker published that engine with compose 5.3.1 and, three days
later, 5.4.0, so both were rehearsed besides 5.8.1. Adding the network and rolling back work on all three; only 5.4.0 and
newer reproduce the outage of 2026-12-11, 5.3.1 does not. The deployer now prints both versions at the top of its log.

`scripts/deploy-prod.sh` plans such a pair as one unit:

| Step     | What the deployer does                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select   | A change under a Dockerfile's directory selects EVERY service built from it. A selected service that names a shared image selects every service naming it, however it was selected.         |
| Build    | `plan_image_builds`: one `compose build` per image. The first planned service builds it; the others are listed under "Shared images" in the log (`builds:` / `shared images:` in `--plan`). |
| Recreate | Every planned service is recreated from that build (`up -d --no-deps --no-build`) and health-waited, as before.                                                                             |
| Refuse   | Two services naming one image but building different Dockerfiles stop the plan with "refusing to guess", before anything is built.                                                          |

**The bug this fixed.** The directory map stopped at the FIRST service built from
a directory, so a change under `apps/claw-live-service/` rebuilt and recreated
`live-service` while a second container from the same directory silently kept
the old code. Tests: five planner tests in `tools/__tests__/deploy-prod.test.mjs`
(fixture compose, through the real `--plan` entry point; all five failed on the
old planner) and the Linux rehearsal `tools/__tests__/deploy-prod-e2e.sh`.

**Order of releases.** A deploy runs the copy of `deploy-prod.sh` that was on
disk when it started (self-copy re-exec). The release that DECLARES a new
container also edits the compose file, a broad-impact path, so even the old
planner selects every service then (it only builds the shared image twice, the
second time from cache). Every later release is planned by the fixed copy.
Shipping the planner fix first is still the clean order.

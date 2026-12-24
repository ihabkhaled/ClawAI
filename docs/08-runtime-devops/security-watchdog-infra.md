# Security Watchdog — Docker and Infra Shape

`apps/claw-security-watchdog` is the "police dog" service the 2026-11-27 incident
(`docs/security/incident-2026-11-27-open-ports-and-signup-farm.md`) led to: an always-on monitor
of the production host's logs, network, nginx, containers, MCP, databases, certs and known
vulnerabilities. This page is its infra reference — the Docker shape, the database, the env vars,
and why it must never be reachable from outside the host. Decision record: [ADR-274](../13-adr/adr-274-security-watchdog-service-exists.md).

What this is for: the Docker shape, database, settings and network rules of the watchdog. For whoever deploys it.

> **Status:** deployed with least privilege since 2026-12-06. `WATCHDOG_AUTO_ACTION_ENABLED` is off. Since ADR-282 a
> confirmed attacker is blocked for 24 hours through a host helper, and admins can switch AI analysis of alerts on.
> No TLS to the service and no Docker socket, on purpose.

## Why this service is different from every other `apps/claw-*-service`

1. **It has no DI container.** `src/main.ts` is a plain `fs.readdir`-and-`import()` loop over
   `src/watchers/<domain>/`, not NestJS. See the workspace `CLAUDE.md`.
2. **It must never be internet-exposed, at any layer.** A watcher that reads production logs,
   network traffic and database activity is the single highest-value target on the host if it
   answers a request from outside it. See
   [nginx-reference.md, "Never-exposed services"](nginx-reference.md#never-exposed-services-security-watchdog)
   — there is no `/api/v1/security-watchdog/*` route anywhere, on purpose, forever; the single exception is the admin
   dashboard API `/api/v1/admin/watchdog/*` (ADR-274 amendment, 2026-12-06). One open point: the self-protection design (`src/self-protection/types.ts`)
   calls for a free _external_ uptime checker polling `GET /health/heartbeat`, but that endpoint is
   mounted on the same combined HTTP server and port as the ADMIN-only alerting and admin-settings
   routes (`src/http/server.ts`) — publishing the whole port to satisfy the heartbeat checker would
   also expose those admin routes. Resolve at the nginx layer (a route for that one path only,
   never the whole port) rather than by publishing the port.
3. **Its data never mixes with another service's.** Own MongoDB container, own generated
   password, own volume, same isolation rule every other service's database already follows
   (`context/database-ownership-map.md`).

## Container shape (`apps/claw-security-watchdog/Dockerfile`)

- Base: `node:${NODE_VERSION}-bookworm-slim` (from `.nvmrc`; Debian, not Alpine — same Node version guard every other service's
  Dockerfile runs; glibc for the TypeScript 7 compiler toolchain at build time).
- No `@claw/shared-*` package dependency: only its own `package.json` is copied into the
  `manifests` build stage, unlike the NestJS services which copy every shared package they use.
- Production dependencies only in the runner stage (`npm ci --omit=dev`); `npm`, `npx` and the
  `npm` package itself are removed from the final image (ADR-246, image-scan compliance).
- Runs as a non-root user (`watchdog`, uid/gid 1001), same pattern as every other service.
- `CMD ["node", "dist/main.js"]` — no `EXPOSE` of a host-reachable port in the Dockerfile itself.

## Its own MongoDB

| Property      | Value                                                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container     | `claw-mongo-security-watchdog` — a dedicated Mongo deployment, never the shared `mongo:7` container audit/client-logs/server-logs already use                                                                                                                                                                   |
| Database name | `claw_security_watchdog` (`WATCHDOG_MONGO_DB`, defaults to this)                                                                                                                                                                                                                                                |
| Collections   | Events, alerts, actions, triage, suppressions and more. Every one is listed in the [data dictionary](../06-data/watchdog-data-dictionary.md)                                                                                                                                                                    |
| Driver        | plain `mongodb` (the native driver), not Mongoose — a deliberate, smaller-surface choice since this service has no complex document relationships to model                                                                                                                                                      |
| Network       | internal docker network only, never a published host port, same binding discipline as every other datastore after the 2026-11-27 incident (`project_security_incident_2026_11_27` lesson: Docker publishes on `0.0.0.0` and bypasses host firewalls unless the compose binding is explicit)                     |
| Password      | generated once by the installer into `WATCHDOG_MONGO_PASSWORD`, baked into `WATCHDOG_MONGO_URI`; never rotated by hand-editing `.env` (an in-place rotation would orphan nothing stored, since Mongo has no encrypted-at-rest column here, but any client still holding the old URI would fail until restarted) |

## Environment variables

| Variable                         | Required          | Purpose                                                                                                                                                                                                                                      |
| -------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WATCHDOG_MONGO_URI`             | Yes               | Full connection string to this service's own Mongo, including its password. Read lazily: the process boots even if Mongo is briefly unreachable, and a failed connect attempt is never cached (`getMongoClient()` retries on the next call). |
| `WATCHDOG_MONGO_PASSWORD`        | Yes (infra)       | The password baked into `WATCHDOG_MONGO_URI`, generated once by the installer.                                                                                                                                                               |
| `WATCHDOG_MONGO_DB`              | No                | Overrides the database name. Default `claw_security_watchdog`.                                                                                                                                                                               |
| `WATCHDOG_AUTO_ACTION_ENABLED`   | No                | Must be the literal string `true` to allow any watcher to take a real remediation step. Default `false`. See ADR-274.                                                                                                                        |
| `WATCHDOG_LOG_LEVEL`             | No                | `pino` log level. Default `info`.                                                                                                                                                                                                            |
| `WATCHDOG_RETENTION_DAYS`        | No                | How old (in days) a `watchdog_events` / `watchdog_findings` / `watchdog_actions` record must be before the retention job archives and deletes it. Default `90` (owner brief: "logs kept 90 days").                                           |
| `WATCHDOG_RETENTION_BATCH_SIZE`  | No                | Max records archived and deleted per batch per pass. Default `500`.                                                                                                                                                                          |
| `WATCHDOG_RETENTION_INTERVAL_MS` | No                | How often the retention job runs a full pass. Default `86400000` (24 hours).                                                                                                                                                                 |
| `WATCHDOG_OFFSITE_ARCHIVE_PATH`  | Yes in production | Base path/bucket the offsite archiver writes under. **The shipped default (a local directory) is a dev/test stopgap, not an offsite copy** — see "Pointing the offsite archiver at real storage in production" below.                        |

No port is published to the host or the public network: this service's own Mongo, and its one
combined HTTP server (`src/http/server.ts`, `WATCHDOG_ALERTING_HTTP_PORT`, default `4100` — the
self-protection heartbeat, the alerting admin routes and the admin-settings admin routes, all
mounted on the same socket), bind only on the internal docker network, enforced at the nginx layer
by having no route at all rather than a closed one, except `/api/v1/admin/watchdog/*` (the dashboard API, admin JWT checked by
the service). See "Why this service is different", item 2
above, for the one open question that wiring must still resolve before the heartbeat's external
uptime checker can reach it.

### Settings for notifications, self-test and address data

| Variable                           | In compose                            | Purpose                                             |
| ---------------------------------- | ------------------------------------- | --------------------------------------------------- |
| `WATCHDOG_WEBHOOK_URL`             | empty (off)                           | Also send every message to this https address       |
| `WATCHDOG_WEBHOOK_SECRET`          | empty                                 | Signs the webhook                                   |
| `WATCHDOG_QUIET_HOURS_UTC`         | empty                                 | Such as `22-07`: holds the digest and weekly report |
| `WATCHDOG_RENOTIFY_AFTER_MINUTES`  | `60`                                  | One reminder for an unread high alert; `0` is off   |
| `WATCHDOG_CAMPAIGN_WINDOW_MINUTES` | `10`                                  | Quiet gap that ends an attack run                   |
| `WATCHDOG_LOGIN_PATHS`             | `/api/v1/auth/login`                  | Paths a `POST` signs in on, comma separated         |
| `WATCHDOG_SELF_TEST_URL`           | prod `https://nginx`, dev empty (off) | Where the self-test sends its request               |
| `WATCHDOG_IP_DATABASE_FILE`        | `/ip-data/ip2asn-combined.tsv`        | [Address database](watchdog-address-database.md)    |
| `WATCHDOG_TOR_EXIT_FILE`           | `/ip-data/tor-exit.txt`               | Tor exit list                                       |

The host directory `/var/lib/claw-watchdog-ip` is mounted read-only at `/ip-data`. The watchdog trusts the internal CA
(`NODE_EXTRA_CA_CERTS=/certs/rootCA.pem`) and the internal certificate lists the name `nginx`, which the self-test
needs. Every other setting is in the [tuning guide](watchdog-tuning-guide.md).

## Retention and the offsite archive (`src/retention/`)

The image creates `/var/lib/watchdog/archive` owned by uid 1001, so the archive volume is writable.

Every record in the retained collections (events, findings, actions, alerts, triage, triage audit) is archived before it is ever deleted — never the other way
around. `runRetentionJob` (`src/retention/retention-job.ts`) pages through records older than
`WATCHDOG_RETENTION_DAYS`, hands each page to an injected `OffsiteArchiver`, and only calls
`deleteByIds` once that exact page's archive write is confirmed. An archiver that throws, or that
confirms fewer records than were handed to it, aborts that collection's pass for the run — nothing
in the failed batch is deleted, and the same records are picked up again on the next scheduled
pass. Unit tests for this (`src/retention/__tests__/retention-job.test.ts`) prove it with fakes: an
archiver wired to always fail results in zero deletes, every time, across every collection.

### The default archiver is a local-filesystem stopgap, not an offsite copy

`LocalFilesystemOffsiteArchiver` (`src/retention/offsite-archiver.ts`) writes a gzip-compressed,
create-only JSONL batch file per collection under `WATCHDOG_OFFSITE_ARCHIVE_PATH`, with a sha256
checksum of the batch recorded in the returned `ArchiveResult`. This satisfies the
`OffsiteArchiver` contract (confirm-or-reject, no partial success) and is safe to run as-is in
dev/test or immediately after a fresh install, but **it is not offsite**: if the host's disk is
lost, both the live Mongo data and this archive are lost together.

### Pointing the offsite archiver at real storage in production

Two ways to close that gap, from least to most work:

1. **Point `WATCHDOG_OFFSITE_ARCHIVE_PATH` at a path that is itself synced off this host** — a
   mounted object-storage bucket (e.g. an `s3fs`/`rclone mount` target), an NFS/SMB mount to
   another host, or a directory an existing backup job (`rsync`, `restic`, …) already picks up on
   its own schedule. No code change: the default archiver just writes into whatever directory this
   variable names.
2. **Implement a real `OffsiteArchiver`** (one method, `archiveBatch(collection, records):
Promise<ArchiveResult>`) that uploads directly to S3, GCS, Backblaze B2, or any other target,
   and wire it into `startRetentionScheduler`'s `overrides.archiver` (see
   `src/retention/retention-scheduler.ts` and the barrel export in `src/retention/index.ts`). This
   is the path to take once a specific provider is chosen — deliberately not chosen by this service
   itself, so a later change of provider is a new small class, not a rewrite of the retention job.

Either way, the one invariant that must hold is the one the unit tests already check: a batch is
deleted from Mongo if and only if its archive write was confirmed first.

## Compose and installers (wired 2026-12-06)

`docker-compose.{dev,prod}.databases.yml` gain `mongo-security-watchdog` (container `claw-mongo-security-watchdog`, volume `mongo-security-watchdog-data`, no published port). `docker-compose.{dev,prod}.services.yml` gain `security-watchdog` (Dockerfile build, internal port 4100, health check on `/api/v1/health`, archive volume `watchdog-archive-data`). `.env.example`, `scripts/install.sh`, `scripts/install.ps1` generate and preserve `WATCHDOG_MONGO_PASSWORD` and `WATCHDOG_MONGO_URI`; `scripts/prod-required-env.manifest` has the three rules (`password`, `derived`, `database`); `scripts/claw.sh` lists the volume.

**Every other place (rule 75, completed 2026-12-06 after the owner pointed out the first pass stopped at the dashboard):** `SECURITY_WATCHDOG_HTTP_PORT` / `SECURITY_WATCHDOG_SERVICE` in `packages/shared-constants`; `SERVICE_URLS['security-watchdog']` (plain http) and the Platform status-page group in health-service, with `SECURITY_WATCHDOG_SERVICE_URL` in the health-service compose `environment:` so its outbound-request guard allows the host; the dashboard route in both nginx edges (`locations.conf`, and `nginx.distributed.conf.template` with `CLAW_WATCHDOG_ORIGIN` in `.env.distributed*`); a `.github/dependabot.yml` docker entry; `vitest.config.ts` coverage thresholds and the `tools/coverage/thresholds.json` entries; the services index, port map, dependency map, README tree, wiki catalog and routing pages. `tools/__tests__/every-service-wired-for-production.test.mjs` and `watchdog-admin-route-only.test.mjs` fail if any of these is removed. **Deliberately not done:** no TLS (`install-tls` HOSTS, `cert-san` rule): re-issuing the production certificate is a maintenance window, so the admin bearer token crosses only the internal docker bridge in plain http until the owner schedules it. `tools/__tests__/every-service-wired-for-production.test.mjs` keeps it that way (rule 75).

## What is live in production and what is not (2026-12-06)

Deployed with least privilege (rules/75): its own Mongo, an explicit environment (not `env_file: ../.env`), `cap_drop: ALL`,
`no-new-privileges`, no host port, one nginx route (the admin dashboard API only), auto-action off, no Docker socket, no host network.

| Part                                                                    | State                                                                                                                  |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Own Mongo, retention job, HTTP server                                   | Live                                                                                                                   |
| `GET /health/heartbeat`                                                 | Served on the internal network only (nginx does not route it). Answers 503 when a watcher is silent or the check fails |
| Alerting: email through the shared `CONTACT_*` settings, webhook if set | Live; email only when `CONTACT_EMAIL_ENABLED=true`                                                                     |
| Log, nginx and cert-vuln watchers                                       | Fed by read-only mounts, see below (prod; dev feeds only the nginx config and TLS paths)                               |
| Container, network, host and fail2ban watchers                          | Need the [host collector](watchdog-host-collector.md) installed; idle without it                                       |
| Postgres, Redis and Mongo watchers                                      | Need the [read-only database users](../11-runbooks/runbook-watchdog-database-monitor.md); idle without them            |
| MCP watcher                                                             | Reads plugin-service's [activity feed](watchdog-mcp-feed.md); idle without it                                          |
| Admin pages (`/admin/security/watchdog`)                                | Reachable through `/api/v1/admin/watchdog/*`, admin only ([API](../04-backend/watchdog-explorer-api.md))               |
| Health service and public status page                                   | Probes `http://security-watchdog:4100/api/v1/health`, listed under Platform                                            |

The Heartbeats page shows which watchers are idle on a given host, and why.

## Read-only host inputs (2026-12-06)

Least privilege (ADR-101, rules/75 item 4): read-only mounts of exactly the needed paths, uid 1001 kept, `cap_drop: ALL`, no `docker.sock`, no `ports`, no `cap_add`, no root. Guard: `tools/__tests__/watchdog-inputs-mounted.test.mjs`.

| Input                  | Host path (prod)                  | In the container           | Env                                                                                        |
| ---------------------- | --------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| nginx access and error | `/var/log/claw-nginx/` (dir, ro)  | `/var/log/claw-nginx/`     | `WATCHDOG_NGINX_ACCESS_LOG_PATHS`, `WATCHDOG_NGINX_ERROR_LOG_PATHS` (both `access.log`)    |
| OS auth log (a copy)   | `/var/lib/claw-watchdog-host/`    | `/host-collector/auth.log` | `WATCHDOG_OS_AUTH_LOG_PATHS`; `group_add: ['4']` (adm, the copy is `root:adm 640`)         |
| nginx config           | `infra/nginx/` (dir, ro)          | `/srv/clawai/infra/nginx/` | the four `WATCHDOG_NGINX_*_CONF_PATH` vars                                                 |
| TLS leaf               | `certs/claw.crt` (existing mount) | `/certs/claw.crt`          | `WATCHDOG_NGINX_TLS_CERT_PATH`                                                             |
| Monitored domain       | n/a                               | n/a                        | `WATCHDOG_MONITORED_DOMAINS=claw-ai.co` (literal; `www` not listed, not verified to serve) |

- The nginx log tap `claw-nginx-logtap.service` runs `docker logs -f claw-nginx >> /var/log/claw-nginx/access.log 2>&1`, so error lines are merged into `access.log`; there is no separate `error.log`. A directory mount survives logrotate.
- **Host prerequisite:** `/var/log/claw-nginx` must exist before compose starts, or Docker creates it root-owned. On production it exists (created with the tap unit, not by `scripts/deploy-prod.sh` or `scripts/ensure-prod-env.sh`, which do not mention it). A fresh host must create the tap first.
- **The sign-in log is copied, never mounted.** A single-file bind mount follows the file, not the name, so until 2026-12-10 the watchdog saw no sign-in after a logrotate until its container was recreated. The host collector copies new lines of `/var/log/auth.log` into its own directory, which is mounted as a directory ([host collector](watchdog-host-collector.md#the-sign-in-log-copy)). All of `/var/log` is never mounted.
- The running and committed nginx config both read the same host files, because `claw-nginx` bind-mounts them; drift between the two is therefore structurally zero until the running config is read from the nginx container (needs a socket, its own ADR).
- Dev: no host nginx tap, host collector or `auth.log` on Windows Docker, so only the config and TLS paths have real inputs; the log watchers stay idle in dev.
- Idle until the host side is installed (ADR-276): container, network, host and fail2ban need `claw-watchdog-collector.service` ([host collector](watchdog-host-collector.md)); db-postgres and db-redis-mongo need the read-only identities from `infra/watchdog-db-provision/provision.sh` ([runbook](../11-runbooks/runbook-watchdog-database-monitor.md)); mcp reads plugin-service's activity feed ([MCP feed](watchdog-mcp-feed.md)). None of them gets the Docker socket.

## Auto-block and AI wiring (ADR-282)

| What                            | Where                                                           |
| ------------------------------- | --------------------------------------------------------------- |
| `/var/lib/claw-watchdog-blocks` | mounted at `/block-outbox`; the only writable host directory    |
| `blocker.json`                  | written by the host helper into the read-only `/host-collector` |
| `infra/nginx/verified-crawlers` | mounted read-only at `/crawler-ranges`                          |
| `CONNECTOR_SERVICE_URL`         | where AI analysis asks for the provider key at call time        |
| `claw-watchdog-blocker.service` | root, no capabilities, installed by `install-fail2ban-rules.sh` |

[Runbook](../11-runbooks/runbook-watchdog-auto-block.md).

## See also

- [ADR-274](../13-adr/adr-274-security-watchdog-service-exists.md) — why this service exists, auto-action off by default, the
  retention/offsite decision.
- [`apps/claw-security-watchdog/README.md`](../../apps/claw-security-watchdog/README.md) — how to
  run it locally, the full env var table, "Adding a new watcher".
- [`docs/11-runbooks/runbook-security-watchdog-setup.md`](../11-runbooks/runbook-security-watchdog-setup.md) —
  standing this service up fresh, including the external heartbeat watcher.
- [`docs/security/incident-2026-11-27-open-ports-and-signup-farm.md`](../security/incident-2026-11-27-open-ports-and-signup-farm.md) —
  the incident this service exists to prevent a repeat of.

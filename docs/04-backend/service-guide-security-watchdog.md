# Service Guide: claw-security-watchdog

## Overview

| Property     | Value                                                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port         | `WATCHDOG_ALERTING_HTTP_PORT`, default `4100`. Bound to the internal docker network only — never published to the host or a public route.                                         |
| Database     | Its own MongoDB (`claw_security_watchdog`), never shared with any other service's Mongo, Postgres or Redis                                                                        |
| Framework    | No DI container — **not NestJS**, unlike every other `apps/claw-*-service`. Each watcher is a plain module exporting `start()`, auto-discovered by `src/main.ts` via `fs.readdir` |
| Env prefix   | `WATCHDOG_`                                                                                                                                                                       |
| Nginx routes | **None, on purpose** (ADR-274). In the dev and prod compose files since 2026-12-06 — see "Production status" below.                                                               |

Watches the production host — server logs, network traffic, nginx, containers, MCP, the
Postgres/Redis/Mongo databases, TLS certs and known vulnerabilities — runs AI models to analyze
and safely verify suspicious events, and alerts an admin through a dashboard and email. Full
contract, env vars and the "adding a new watcher" steps: [`README.md`](../../apps/claw-security-watchdog/README.md).
Why this service exists as its own isolated service, and why remediation defaults off: [ADR-274](../13-adr/adr-274-security-watchdog-service-exists.md).

## Production status (2026-12-06)

In `docker-compose.{dev,prod}.services.yml` and `*.databases.yml` (its own `mongo-security-watchdog`), the installers and
the production `.env` manifest. Least privilege: explicit environment, `cap_drop: ALL`, `no-new-privileges`, no host port,
no Docker socket, auto-action off. What runs and what is idle:

- **Live:** its own Mongo, the retention job, the combined HTTP server and `GET /health/heartbeat`, alerting findings and
  the email digest (when `CONTACT_EMAIL_ENABLED=true`).
- **Fed by the host (ADR-276):** the network, container, host-health and fail2ban watchers read snapshots written every 15 s by
  `claw-watchdog-collector.service` (read-only mount `/host-collector`). Without a fresh snapshot they say `host-collector-missing`
  or `host-collector-stale`, never "all fine".
- **Needs credentials:** the Postgres, Redis and Mongo watchers read through read-only identities provisioned by
  `infra/watchdog-db-provision/provision.sh`; the MCP watcher polls plugin-service's metadata-only activity feed. Unset = idle
  `source-not-configured` / `feed-not-wired`, said on the dashboard.
- **Dashboard:** `/admin/security/watchdog` reaches the service through one nginx path, `/api/v1/admin/watchdog/*`
  (ADR-274 amendment). The service verifies the admin JWT and serves `GET alerts`, `POST alerts/:id/ack`, `GET heartbeats`,
  `GET heartbeats/history`, `GET events`, `GET insights`, `GET alerts/search`, `GET actions/search` and `GET export` (search syntax,
  filters, pagination, facets, severity classes, verdicts and file export: [explorer API](watchdog-explorer-api.md)) and `GET actions` (the auto-action audit log and fail2ban bans). Idle watchers have no
  events, so they read as never reported. Each call also checks the session live: auth-service's internal
  `GET /api/v1/internal/sessions/:id/state` says whether it was revoked or its password change is still pending, and the
  routes answer 401, 403 or 503 (fails closed). The container sets `NODE_EXTRA_CA_CERTS` so that call verifies TLS.
  nginx matches exactly those endpoints, and the service itself refuses any raw path containing `..`, a backslash or an
  encoded dot, slash or backslash (`isPathEscapeAttempt` in `src/http/server.ts`), so a routed path cannot be walked to
  `/health/heartbeat` or `/watchdog/admin/*`.

Full table and rationale: [security-watchdog-infra.md](../08-runtime-devops/security-watchdog-infra.md).

## Architecture: watchers, not controllers

`src/watchers/<domain>/index.ts` exports a `start()` function; `src/main.ts` lists
`src/watchers/` with `fs.readdir` on boot and calls every exported `start()` — never a hardcoded
list, never edited when a watcher is added or removed. One watcher throwing during `start()` is
caught and logged; it never stops the others. A watcher reports a finding by calling
`emitWatchdogEvent` (`src/shared/event-bus.ts`), which never throws and never blocks on Mongo —
it queues in memory and persists to `watchdog_events` in the background, retrying if Mongo is
briefly down.

Shipped watcher domains: `log`, `network`, `nginx`, `container`, `mcp`, `db-postgres`,
`db-redis-mongo`, `cert-vuln`, `fail2ban`, `host`.

Cross-cutting jobs that are **not** per-domain watchers, started directly by `src/main.ts`
alongside the watcher loop:

- `retention/index.ts#start()` — the 90-day retention scheduler (below).
- `alerting/index.ts#start({ startHttpServer: false })` — the findings watcher and digest
  scheduler; its own standalone HTTP listener is turned off because...
- `http/server.ts#startWatchdogHttpServer()` — the one real `node:http` server for the whole
  service, on `WATCHDOG_ALERTING_HTTP_PORT`. It mounts, in order: `GET /health/heartbeat`
  (self-protection), `/api/admin/watchdog/alerts*` (alerting), `/watchdog/admin/*`
  (admin-settings).

## Own-database isolation

This service's MongoDB is never shared with another service's database (ADR-274). Read and
persist only through `src/shared/mongo-client.ts`'s three collection getters
(`getWatchdogEventsCollection`, `getWatchdogFindingsCollection`, `getWatchdogActionsCollection`)
— a lazy singleton `MongoClient`; never open a second connection from a watcher.

## Auto-action safety default (do not change without an ADR)

`src/shared/feature-flags.ts` exports `WATCHDOG_AUTO_ACTION_ENABLED`, hard-defaulted to `false`.
Every watcher that can take a remediation action (stop a container, ban an IP, rotate a
credential, …) checks this flag immediately before acting and treats anything other than the
literal string `"true"` as off — a model-driven false positive must never act on production on
its own (ADR-274).

## Retention (90 days, offsite copy before delete)

`src/retention/` reads `watchdog_events`, `watchdog_findings` and `watchdog_actions` and, for
records older than `WATCHDOG_RETENTION_DAYS` (default 90), archives each batch offsite **first**
and only deletes that exact batch once the archive write is confirmed. A failed archive write
means zero deletes for that pass; the same records are retried on the next scheduled pass. The
shipped `LocalFilesystemOffsiteArchiver` is a dev/test stopgap, not an offsite copy — production
must point `WATCHDOG_OFFSITE_ARCHIVE_PATH` at a path itself synced off-host, or supply a real
`OffsiteArchiver` (S3/GCS/Backblaze B2/…).

## Admin auth and permission

`apps/claw-security-watchdog/src/admin-settings/auth/verify-watchdog-access-token.ts` and
`alerting/http/verify-admin-token.utility.ts#verifyAdminAccessToken` pin the same hardened JWT
contract every other service's `AuthGuard` uses (`@claw/shared-constants`'s `JWT_ALGORITHM`,
`USER_JWT_AUDIENCE`, `USER_JWT_ISSUER`, `USER_TOKEN_KIND`, and the closed `UserRole` enum) — an
`ADMIN`-role token is let through before any entitlements lookup, otherwise
`Permission.ADMIN_SECURITY_WATCHDOG_MANAGE` gates this service's own admin-settings write
endpoints. The call to auth-service for a non-admin role's entitlements goes through
`@claw/shared-utilities/url-guard`'s `assertSafeRequestUrl` (the SSRF guard, TD-038) rather than
`@claw/shared-utilities`'s default export, because the package root also exports a Nest-coupled
HTTP client and this service may never introduce `@nestjs/*`.

The frontend's read-only dashboard is gated on the separate, broader `Permission.ADMIN_SYSTEM_VIEW`
instead (`packages/shared-types/README.md` "Security Watchdog admin permission").

## Baseline rules

This workspace is still a Claw backend service for everything that is not Nest-specific:
[backend-service-baseline.md](backend-service-baseline.md) — no `any`, no `console.log` (use
`src/shared/logger.ts`), no `!` non-null assertion, no `process.env` outside a dedicated config
reader, every function an explicit return type, no default exports, every third-party library
wrapped in its own utility file. Full workspace rules: `apps/claw-security-watchdog/CLAUDE.md`.

## Heartbeats, idle vs silenced, alerts (2026-12-06)

`GET /api/admin/watchdog/heartbeats` (admin JWT plus live session) returns a bare JSON array, one object per dashboard domain (container, db-postgres, db-redis, db-mongo, log, network, nginx, cert, vuln, mcp):

```json
{
  "domain": "nginx",
  "state": "idle",
  "reason": "input-missing:cert",
  "message": "The nginx watcher cannot read its cert file; mount it read-only into the watchdog.",
  "lastHeartbeatAt": "2026-12-06T10:00:00.000Z",
  "lastEventAt": null,
  "lastSeenAt": "2026-12-06T10:00:00.000Z"
}
```

`state` is `active`, `idle` (alive, no input, by design or missing setup) or `silenced` (stopped reporting). `lastEventAt` is the newest `watchdog_events.detectedAt` for the domain; `lastSeenAt = lastHeartbeatAt ?? lastEventAt` (backward compatible). A domain with no registry row is `silenced` with reason `not-reporting`.

`GET /api/admin/watchdog/alerts` rows may carry `occurrenceCount`, `firstSeenAt`, `lastSeenAt` (absent on legacy rows) and the statuses `stored` and `email-failed`. Events collapse into one alert per (domain, source, summary).

The mounted `/health/heartbeat` handler uses the process-wide registry the watchers report into. The nginx watcher calls `reportWatcherActive`/`reportWatcherIdle('nginx', ...)` on every drift, traffic and TLS pass; its inputs are read-only files.

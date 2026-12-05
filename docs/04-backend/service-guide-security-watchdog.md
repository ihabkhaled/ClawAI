# Service Guide: claw-security-watchdog

## Overview

| Property     | Value                                                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port         | `WATCHDOG_ALERTING_HTTP_PORT`, default `4100`. Bound to the internal docker network only — never published to the host or a public route.                                         |
| Database     | Its own MongoDB (`claw_security_watchdog`), never shared with any other service's Mongo, Postgres or Redis                                                                        |
| Framework    | No DI container — **not NestJS**, unlike every other `apps/claw-*-service`. Each watcher is a plain module exporting `start()`, auto-discovered by `src/main.ts` via `fs.readdir` |
| Env prefix   | `WATCHDOG_`                                                                                                                                                                       |
| Nginx routes | **None yet.** Not wired into any `docker/docker-compose.*.yml` or nginx config — see "Not yet deployed" below.                                                                    |

Watches the production host — server logs, network traffic, nginx, containers, MCP, the
Postgres/Redis/Mongo databases, TLS certs and known vulnerabilities — runs AI models to analyze
and safely verify suspicious events, and alerts an admin through a dashboard and email. Full
contract, env vars and the "adding a new watcher" steps: [`README.md`](../../apps/claw-security-watchdog/README.md).
Why this service exists as its own isolated service, and why remediation defaults off: [ADR-274](../13-adr/adr-274-security-watchdog-service-exists.md).

## Not yet deployed (honest status)

This service, its Dockerfile and its admin dashboard (`apps/claw-frontend` —
`/admin/security/watchdog`) are code-complete and gated, but as of 2026-12-05 **nothing runs
them**: no `docker/docker-compose.*.yml` declares a `security-watchdog` service or its own
`mongo-security-watchdog`, and no nginx config exposes a route to it. The Dockerfile itself
says so: "the compose wiring a follow-up infra agent adds must bind both to 127.0.0.1 / the
internal network only, never `0.0.0.0`." Wiring it into dev and prod compose, giving it its own
Mongo container and (if the dashboard needs browser reachability) an nginx route is tracked as
a separate, explicit follow-up — see [skills/add-a-new-service.md](../../skills/add-a-new-service.md)
and [rules/05](../../rules/05-infra-rules.md).

The frontend dashboard's own repository note is equally honest: `GET /admin/watchdog/alerts`
and `POST /admin/watchdog/alerts/:id/ack` are implemented; `GET /admin/watchdog/heartbeats` and
`GET /admin/watchdog/actions` are shapes the frontend defines ahead of the backend and currently
answer a plain 404 (`apps/claw-frontend/src/repositories/admin/security-watchdog.repository.ts`).
The dashboard's heartbeat strip and actions list render their existing error-plus-retry state for
that until those two routes ship.

## Architecture: watchers, not controllers

`src/watchers/<domain>/index.ts` exports a `start()` function; `src/main.ts` lists
`src/watchers/` with `fs.readdir` on boot and calls every exported `start()` — never a hardcoded
list, never edited when a watcher is added or removed. One watcher throwing during `start()` is
caught and logged; it never stops the others. A watcher reports a finding by calling
`emitWatchdogEvent` (`src/shared/event-bus.ts`), which never throws and never blocks on Mongo —
it queues in memory and persists to `watchdog_events` in the background, retrying if Mongo is
briefly down.

Shipped watcher domains: `log`, `network`, `nginx`, `container`, `mcp`, `db-postgres`,
`db-redis-mongo`, `cert-vuln`.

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

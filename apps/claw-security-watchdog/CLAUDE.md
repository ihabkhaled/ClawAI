# Claw Security Watchdog — Development Rules

## Service overview

Watches the production host (server logs, network, nginx, containers, MCP, Postgres/Redis/Mongo,
TLS certs, known vulnerabilities), runs AI models to analyze and safely verify suspicious events,
and alerts an admin via dashboard + email. Full contract and env vars: [`README.md`](README.md).

**HTTP surface** (`src/http/server.ts`, port 4100, plain http, no host port): `GET /api/v1/health` (liveness, health-service and the container check), `GET /health/heartbeat` (the watchers' verdict, never routed), `/api/admin/watchdog/{alerts,alerts/:id/ack,heartbeats,actions}` (the dashboard API; nginx routes exactly these as `/api/v1/admin/watchdog/*`, the service checks the admin JWT and the live session through auth-service's internal `sessions/:id/state`, failing closed) and `/watchdog/admin/*` (settings, never routed). A path with `..`, a backslash or an encoded dot or slash is refused.

**This is not a NestJS service** — unlike every other `apps/claw-*-service`, it has no DI
container. Each watcher is a plain module under `src/watchers/<domain>/index.ts` exporting a
`start()` function, dynamically imported by `src/main.ts` (`fs.readdir`, no hardcoded list). Keep
it that way: do not introduce `@nestjs/*` here, and do not add your watcher's name to `main.ts`.

## Ownership

- `src/shared/*` is the shared skeleton. Treat it as a stable contract: `event-bus.ts`,
  `mongo-client.ts` and `feature-flags.ts` export exactly what README.md documents. If your
  watcher needs something new from one of these files, add an export, don't change the shape of
  an existing one out from under every other watcher.
- `src/main.ts` is owned by the skeleton, not by any watcher. It needs no edit when a watcher is
  added or removed.
- `src/watchers/<your-domain>/` is yours alone once you create it. One subsystem agent per
  directory; never edit another watcher's directory.

## Baseline rules that still apply

This workspace is still a Claw backend service for everything that isn't Nest-specific:
[`docs/04-backend/backend-service-baseline.md`](../../docs/04-backend/backend-service-baseline.md)
— no `any`, no `console.log` (use `src/shared/logger.ts`), no `!` non-null assertion, no
`process.env` outside a dedicated config reader, every function has an explicit return type, no
default exports, every third-party library wrapped in its own utility file (`src/shared/logger.ts`
is that wrapper for `pino`; add one the same way for any new library).

## Safety defaults (do not change without an ADR)

- `WATCHDOG_AUTO_ACTION_ENABLED` (`src/shared/feature-flags.ts`) is hard-defaulted to `false`.
  Every watcher that can take a remediation action (stop a container, ban an IP, rotate a
  credential, …) MUST check this flag immediately before acting and treat anything other than the
  literal string `"true"` as off.
- This service has its own MongoDB, never shared with another service's database, never bound to
  a public port. See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md).

## Commands

```bash
npm run dev
npm run build
npm run typecheck
npm run lint
npm test
```

## Per-workspace docs this file does not duplicate

Root [`CLAUDE.md`](../../CLAUDE.md) and [`AGENTS.md`](../../AGENTS.md) for monorepo-wide rules
(QA evidence, security pass, git/hooks, docs-move-with-code). This file adds only what is
specific to `claw-security-watchdog`.

## Alerting: events become alerts (no AI needed)

`src/alerting` reads **`watchdog_events`** (severity `suspicious` / `confirmed-threat`) through
`WatchdogEventsPoller` (backlog newer than `WATCHDOG_RETENTION_DAYS` once at start, then a 5 s poll;
Mongo is standalone, no change streams) and, as before, `watchdog_findings`. Identical events
collapse into ONE alert per (domain, source, summary) (`dedupeKey`, `occurrenceCount`, `lastSeenAt`);
the counter is idempotent by event order, so a restart never double counts. confirmed-threat is
high (one immediate email), suspicious is low (digest). Alert status `stored` = kept, no email sent
(email disabled); `email-failed` = send threw; only `emailed`/`digested` mean a message left.

Alerts carry `category`: `monitoring-gap` (ONLY `rawEvidence.kind` monitoring-gap / config-source-unavailable, which
a watcher declares for a gap in its own inputs) or `threat`. Tamper signals (source `watchdog-self-protection`: a broken
log chain, a silenced watcher) are always threats: they email and never auto-close. A log source that WAS readable and
stops being readable emits a `suspicious` `log-input-lost` event (a source never readable stays a quiet idle). A recurrence
that reopens an ACKNOWLEDGED alert is a new occurrence: the alert goes back to pending and can email again (not for gaps or
stale backlog). `AlertResolutionSweeper`
(on start, then every 10 min) auto-acknowledges gap alerts not seen for 6 h (`acknowledgedByUserId: 'system'`,
`resolvedReason: 'not-seen-for-6h'`); threats are never auto-closed; a newer event reopens a closed gap alert.

The nginx traffic tailer (`createFileTailer`) starts at the END of an access log that already exists (`tail -f`), and at the first
line of one that appears later. Reading the history from byte 0 counted it as one burst and raised false "baseline 0" spikes and an
email on every restart (found on production 2026-12-06).

The log watcher's admin-route detector flags a 401/403 under `WATCHDOG_ADMIN_ROUTE_PREFIXES`, except under
`WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES` (default `/api/v1/users/me`): a signed-out browser pinging its own routes is not an attack.

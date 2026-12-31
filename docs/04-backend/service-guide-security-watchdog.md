# Service Guide: claw-security-watchdog

## Overview

| Property     | Value                                                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port         | `WATCHDOG_ALERTING_HTTP_PORT`, default `4100`. Bound to the internal docker network only — never published to the host or a public route.                                         |
| Database     | Its own MongoDB (`claw_security_watchdog`), never shared with any other service's Mongo, Postgres or Redis                                                                        |
| Framework    | No DI container — **not NestJS**, unlike every other `apps/claw-*-service`. Each watcher is a plain module exporting `start()`, auto-discovered by `src/main.ts` via `fs.readdir` |
| Env prefix   | `WATCHDOG_`                                                                                                                                                                       |
| Nginx routes | Only the admin API, `/api/v1/admin/watchdog/*` (ADR-274 amendment). Nothing else is routed.                                                                                       |

Watches the production host — server logs, network traffic, nginx, containers, MCP, the
Postgres/Redis/Mongo databases, TLS certs and known vulnerabilities — runs AI models to analyze
and safely verify suspicious events, and alerts an admin through a dashboard and email. Full
contract, env vars and the "adding a new watcher" steps: [`README.md`](../../apps/claw-security-watchdog/README.md).
Why this service exists as its own isolated service, and why remediation defaults off: [ADR-274](../13-adr/adr-274-security-watchdog-service-exists.md).

## Incident evidence (log lines on an alert)

Off by default. When `watchdog.evidence.enabled` is on, a new or reopened **high threat** alert gets
one snapshot (`src/evidence/`), taken after the window plus a delay, from
`GET /api/v1/internal/server-logs/window` (service token, `SERVER_LOGS_SERVICE_URL`). Not taken for
noise campaigns, own work, suppressed alerts or analysis findings without an event. A plain
duplicate of an alert that is still open asks for nothing.

- **Kept:** time, service, level, status, method, route, request id, user id, username, email, IP,
  error code, statement verb and tables. Each row is rebuilt from that list; line text is never
  stored and credential shapes are redacted.
- **Reads:** the request id across all services, then nginx, the alert's database and any service
  seen for that request, each on its own. Kept rows share the request id or the source IP, or are
  WARN/ERROR/FATAL.
- **States:** `pending`, `collecting`, `collected` (may be empty, which does not prove nothing
  happened), `partial`, `unavailable`, `skipped` (`too-old` over 10 minutes, `hourly-cap`).
- **Where it shows:** `logEvidence` on `GET alerts/:id` only, added in the route handler, so AI
  analysis, export and e-mail never read it.
- **Storage:** `watchdog_alert_evidence`, one row per alert, in normal backups, under the same
  90-day retention and archive as the other collections. A reopen replaces the row with a fresh
  `pending` snapshot (`claimedAt` null, `attempts` 0) even while a run is collecting it; that run no
  longer matches `finish` and its late result is dropped. When no row exists the reopen upserts one.
- **Hourly cap:** `maxPerHour` is global across alerts and counts takes, not rows. Each row keeps
  its take times (`takenAt`, pruned to the last hour; a reopen carries the earlier ones over) and
  `countSince` sums the times since one hour before the alert was created. A retake counts again; a
  refused request adds no take and keeps the earlier ones. A refused reopen (`hourly-cap` or
  `too-old`) writes nothing over a taken or queued snapshot, so its rows and times stay; only a
  `skipped` row is replaced. Rows written before `takenAt` existed
  count once by `createdAt`, unless they are `skipped`.
- **Settings** (`GET/PUT/DELETE /api/v1/admin/watchdog/tunable-settings[/:key[/history]]`, ADMIN):
  `watchdog.evidence.` `enabled` (false), `delaySeconds` (60), `windowSeconds` (60), `maxRows`
  (100), `maxKilobytes` (64), `maxPerHour` (20), `timeoutSeconds` (5), `maxAttempts` (3). The admin
  web screen lists them at `/admin/settings/watchdog`. No Mongo transactions: a version check stops
  two writers, and the history row is written just after the value.
- **Limits:** one answer holds at most 200 rows, so a busy minute gives `partial`. An intruder who
  owns a service can forge or silence its lines.

## Watchdog documents

| Question                            | Document                                                                                                                                                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What do the pages and numbers mean? | [Dashboard guide](../05-frontend/watchdog-dashboard-guide.md), [glossary](watchdog-glossary.md), [FAQ](watchdog-faq.md)                                                                                                                                          |
| I got an alert. What now?           | [Alert triage](../11-runbooks/runbook-watchdog-alert-triage.md), [served attack](../11-runbooks/runbook-watchdog-served-attack.md)                                                                                                                               |
| A metric alert (Deep research)      | [Deep research alerts](../11-runbooks/runbook-deep-research-alerts.md): the `metric-alerts` job reads Prometheus ([ADR-353](../13-adr/adr-353-firing-metric-alerts-reach-the-operator-through-the-watchdog.md))                                                  |
| What can it detect?                 | [Detector catalog](watchdog-detector-catalog.md), [signature reference](watchdog-signature-reference.md), [outcome coverage](watchdog-outcome-coverage.md)                                                                                                       |
| How does data flow and where is it? | [Data flow](../03-architecture/watchdog-data-flow.md), [data dictionary](../06-data/watchdog-data-dictionary.md)                                                                                                                                                 |
| API and UI                          | [API](watchdog-explorer-api.md), [UI](../05-frontend/watchdog-explorer-ui.md)                                                                                                                                                                                    |
| Settings                            | [Tuning guide](../08-runtime-devops/watchdog-tuning-guide.md), [address database](../08-runtime-devops/watchdog-address-database.md)                                                                                                                             |
| Deploy and host                     | [Setup](../11-runbooks/runbook-security-watchdog-setup.md), [infra](../08-runtime-devops/security-watchdog-infra.md), [host collector](../11-runbooks/runbook-watchdog-host-collector.md), [database users](../11-runbooks/runbook-watchdog-database-monitor.md) |
| Single watchers                     | [Container and host](../08-runtime-devops/watchdog-container-and-host-watchers.md), [host logins](../08-runtime-devops/watchdog-host-auth-detectors.md), [MCP feed](../08-runtime-devops/watchdog-mcp-feed.md)                                                   |

## Production status (2026-12-06)

In `docker-compose.{dev,prod}.services.yml` and `*.databases.yml` (its own `mongo-security-watchdog`), the installers and
the production `.env` manifest. Least privilege: explicit environment, `cap_drop: ALL`, `no-new-privileges`, no host port,
no Docker socket, `WATCHDOG_AUTO_ACTION_ENABLED` off (the 24-hour block of ADR-282 has its own switch). What runs and what is idle:

- **Live:** its own Mongo, the retention job, the combined HTTP server and `GET /health/heartbeat`, self-protection
  ([ADR-285](../13-adr/adr-285-watchdog-guards-itself-and-publishes-only-ok-or-not-ok.md): the event hash chain, a
  self-check every minute, the admin request limit, the public ok / not-ok check), alerting findings and the email digest
  (when `CONTACT_EMAIL_ENABLED=true`).
- **Fed by the host (ADR-276):** the network, container, host-health and fail2ban watchers read snapshots written every 15 s by
  `claw-watchdog-collector.service` (read-only mount `/host-collector`). Without a fresh snapshot they say `host-collector-missing`
  or `host-collector-stale`, never "all fine". A container counts as missing only after it was seen running
  (one that was created, never started and removed is not reported).
- **Needs credentials:** the Postgres, Redis and Mongo watchers read through read-only identities provisioned by
  `infra/watchdog-db-provision/provision.sh`; the MCP watcher polls plugin-service's metadata-only activity feed. Unset = idle
  `source-not-configured` / `feed-not-wired`, said on the dashboard.
- **Dashboard:** `/admin/security/watchdog` reaches the service through one nginx path, `/api/v1/admin/watchdog/*`
  (ADR-274 amendment). The service verifies the admin JWT and serves `GET alerts`, `GET alerts/:id`, `POST alerts/:id/ack`, `GET heartbeats`,
  `GET heartbeats/history`, `GET events`, `GET insights`, `GET alerts/search`, `GET actions/search` and `GET export` (search syntax,
  filters, pagination, facets, severity classes, verdicts and file export: [explorer API](watchdog-explorer-api.md)) and `GET actions` (the auto-action audit log and fail2ban bans). It also serves triage, suppressions, `GET dashboard` and `GET addresses/:ip` (same document). Idle watchers have no
  events, so they read as never reported. Each call also checks the session live: auth-service's internal
  `GET /api/v1/internal/sessions/:id/state` says whether it was revoked or its password change is still pending, and the
  routes answer 401, 403 or 503 (fails closed). The container sets `NODE_EXTRA_CA_CERTS` so that call verifies TLS.
  nginx matches exactly those endpoints, and the service itself refuses any raw path containing `..`, a backslash or an
  encoded dot, slash or backslash (`isPathEscapeAttempt` in `src/http/server.ts`), so a routed path cannot be walked to
  `/health/heartbeat` or `/watchdog/admin/*`. One more exact path is public: `/api/v1/watchdog-check`, which reaches only
  `/health/public-check` and answers `{"ok":true|false}`.

Full table and rationale: [security-watchdog-infra.md](../08-runtime-devops/security-watchdog-infra.md).

## Architecture: watchers, not controllers

`src/watchers/<domain>/index.ts` exports a `start()` function; `src/main.ts` lists
`src/watchers/` with `fs.readdir` on boot and calls every exported `start()` — never a hardcoded
list, never edited when a watcher is added or removed. One watcher throwing during `start()` is
caught and logged; it never stops the others. A watcher reports a finding by calling
`emitWatchdogEvent` (`src/shared/event-bus.ts`), which never throws and never blocks on Mongo —
it queues in memory and persists to `watchdog_events` in the background, retrying if Mongo is
briefly down. The queue is bounded; an overflow is dropped, counted and reported as one monitoring gap
([data flow](../03-architecture/watchdog-data-flow.md#3-an-event-is-emitted)).

Shipped watcher domains: `log`, `network`, `nginx`, `container`, `mcp`, `db-postgres`,
`db-redis-mongo`, `cert-vuln`, `fail2ban`, `host`.

`db-postgres` does not run the injection rules on our own backup: a `pg_dump` session on the database's local socket (`client_port = -1`). The name alone is not enough, because a network client may set it; an injection that arrives through a service connects over TCP.

**Signed own-work pass.** `src/own-pass` verifies an Ed25519 pass that says who is doing what: actor, scopes (`database`, `container`, `auth`, `web`, `server`), at most two hours, one-time nonce. `scripts/watchdog/own-pass.mjs keygen|sign|send` makes it; the private key stays on the signer's machine and the watchdog holds public keys only, each with a `validUntil` at most 180 days ahead ([ADR-336](../13-adr/adr-336-unattended-work-signs-on-the-server-and-admins-can-block-by-hand.md)). A pass labels an alert as ours and never hides it. `ownWorkLabel` decides which: the event must fall inside the pass window and scope, anything seen from an IP address must come from the pass's own address, and only these evidence kinds are labelled: `container-missing`, `not-running`, `unhealthy` (deploy or restart) and `long-running-query` (backup or migration). Every other kind, an unknown one or none at all is alerted as usual. `acceptOwnPass` records an accepted pass once in `watchdog_own_passes`, keyed by its nonce, so a second submission is refused as replayed. A signed-in admin submits it to `POST /api/admin/watchdog/own-pass`; Deploys and backups use `scripts/watchdog/announce-own-work.sh`, which hands a `deploy` pass to `node dist/own-pass/host-submit-cli.js` with `docker exec` (database, container and server scopes only). `src/own-pass/public-keys.ts` lists `owner`, `claude`, `clawai-agent` and `codex`; `deploy` is not listed yet, so deploys and backups are still alerted until the server key is made ([runbook](../11-runbooks/runbook-watchdog-own-work-pass.md)).

Listed public keys (`public-keys.ts`, valid to 2027-06-26): `owner`, `claude`, `clawai-agent`, `codex` and, since
2026-12-30, the server's `deploy` key.

How the label is applied (`src/own-pass/own-work-labeller.ts` reads the accepted passes whose window covers the event's time):

- Alerting: the alert is stored with `ownWorkActor` and status `stored`, so it is listed and counted but gets no immediate e-mail, digest, summary or reminder. Severity is unchanged. It has its own dedupe key and joins no campaign, so an event no pass covers can never fold into it.
- Automatic block: an address is left alone only when every finding waiting on it is labelled (at most 200; more counts as not ours). No block record is written; the decision is logged.
- Fails toward alarming: if the passes cannot be read, nothing is labelled.
- Not covered: alerts made from `watchdog_findings` (AI analysis) are never labelled, because a finding has no evidence kind to check.

Cross-cutting jobs that are **not** per-domain watchers, started directly by `src/main.ts`
alongside the watcher loop:

- `retention/index.ts#start()` — the 90-day retention scheduler (below).
- `alerting/index.ts#start({ startHttpServer: false })` — the findings watcher and digest
  scheduler; its own standalone HTTP listener is turned off because...
- `http/server.ts#startWatchdogHttpServer()` — the one real `node:http` server for the whole
  service, on `WATCHDOG_ALERTING_HTTP_PORT`. It mounts, in order: `GET /health/heartbeat` and
  `GET /health/public-check` (self-protection), `/api/admin/watchdog/*` (the admin API), `/watchdog/admin/*`
  (admin-settings), the last two behind the admin request limit. A request target that is not a URL is answered `400`.
  Rate limits count nginx's `X-Real-IP` when the connection comes from a private address, otherwise the socket address,
  never `X-Forwarded-For`, and remember at most 10,000 sources.

## From a log line to an alert (ADR-278)

1. The log watcher parses an nginx access line (`claw_edge`, `claw_media`, `claw_oauth` or `claw_plugin_oauth`: one shape). An unreadable status does not drop the line.
2. `src/outcome/` says what the server answered. Request text is redacted and capped before it is stored.
3. The detectors raise a kind. A request that read a server file (in the path or a file parameter) and was served is
   `attack-served`: critical, immediate email.
   Attack text that got nothing back is low.
4. The event is stored with `rawEvidence.kind` and `rawEvidence.outcome`, then becomes or joins an alert. The outcome class is part
   of the alert key.
5. The dashboard and the email show the outcome and the guidance from `src/catalog/`
   ([detector catalog](watchdog-detector-catalog.md), English).

The rules table and the reasons: [ADR-278](../13-adr/adr-278-watchdog-attack-outcome-and-grouping.md).

### Modules added on top of this

The HTTP shapes are in the
[explorer API](watchdog-explorer-api.md#campaigns).

| Module          | What it does                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/campaign`  | groups one attack run into one alert; groups scans refused at the edge as background noise                 |
| `src/triage`    | notes, snooze, resolve, bulk acknowledge, suppression rules with expiry, false-positive counts             |
| `src/notify`    | webhook notifications (the only new channel)                                                               |
| `src/dashboard` | funnel, top attackers, attack families, needs-attention list, time to acknowledge, self-test result        |
| `src/ip-intel`  | address profile from our own data, plus country and network from an offline database file; no live lookups |
| `src/self-test` | a harmless known-bad request through the real edge; if it is not refused and recorded, a `monitoring-gap`  |

A suppression rule can never hide a `served`, `server-error` or `unknown` outcome. The AI layer stays off and the service
still bans nothing.

`src/signals` ([ADR-283](../13-adr/adr-283-watchdog-sets-traps-and-watches-sign-ins-secrets-bots-and-outbound-traffic.md))
adds decoy traps, the per-account and session watch (from auth-service's sign-in feed, polled every 30 s), the secret-leak
watch, 429 and bot counts, and new outbound destinations after an attack. Its page is `/admin/security/watchdog/signals`.

nginx does not log which request limit refused, so the route decides (`ROUTE_BUDGETS` in `signals/traffic/rate-limit-budget.ts`).
A new `limit_req` zone in `infra/nginx/locations.conf` is added there in the same change; `traffic.spec.ts` fails until it is.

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

## Automatic block and AI advice (ADR-282)

The one exception to the flag above. `src/response/` blocks an address for 24 hours when the access log confirms an
attack. The switch is a database row, on by default. The container only writes
`/block-outbox/requests.json`; `claw-watchdog-blocker.service` on the host applies it through the `claw-watchdog`
fail2ban jail. It never blocks private, own, search-crawler or recent-admin addresses, and never signs anyone out.

An admin can also block one address by hand: `POST /api/admin/watchdog/response/blocks` with `address` and `reason` (`scripts/watchdog/block-ip.mjs`). Every never-block rule and cap applies, the caller's own address is refused, it lasts 24 hours and touches no account ([ADR-336](../13-adr/adr-336-unattended-work-signs-on-the-server-and-admins-can-block-by-hand.md)).

`src/ai-alerts/` asks a model to explain alerts. Off until an admin switches it on, redacted input. It uses no credit
or quota: only the watchdog's own code can run it, at most 3 calls a minute and 30 an hour
([ADR-290](../13-adr/adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md)). Nothing it says can cause a block. The immediate alert e-mail and its reminder print the explanation when there is one
(`src/ai-alerts/email-advice.ts`): an e-mail waits at most 10 seconds for it and leaves without it otherwise.

Rules and reasons: [ADR-282](../13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md). Install and undo: [runbook](../11-runbooks/runbook-watchdog-auto-block.md).

## Retention (90 days, offsite copy before delete)

`src/retention/` reads `watchdog_events`, `watchdog_findings`, `watchdog_actions`,
`watchdog_alerts`, `watchdog_alert_triage` and `watchdog_triage_audit` and, for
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

`GET /api/admin/watchdog/alerts` rows may carry `occurrenceCount`, `firstSeenAt`, `lastSeenAt`, `kind`, `outcome`, `outcomeCounts` (absent on legacy rows) and the statuses `stored` and `email-failed`. Events about a web request collapse into one alert per (domain, source, kind, outcome class, method, path); all other events per (domain, source, summary).

The mounted `/health/heartbeat` handler uses the process-wide registry the watchers report into. The nginx watcher calls `reportWatcherActive`/`reportWatcherIdle('nginx', ...)` on every drift, traffic and TLS pass; its inputs are read-only files.

## Accounts behind a blocked address (2026-12-28)

Before writing an address block, `response/account-block.client.ts` asks auth-service
`internal/abuse/attack-block` to ban the accounts seen on that address (30 days back, 7 days of ban,
admins excluded). The counts are appended to the block reason; a failed call never stops the address
block. Details: ADR-282 update of 2026-12-28.

Unblock calls `internal/abuse/attack-unblock` first, for every block of that address in the last 7 days, and lifts the
address only if that worked (503 `UNBLOCK_FAILED` otherwise). Hand-made blocks touch no accounts. Details: ADR-282 update
of 2026-12-30.

## The query behind a database alert

The alert detail returns `query` (database, statement with literals removed, matched patterns) for alerts whose evidence holds `normalizedQuery`; the admin screen shows it as plain text. It does not prove the statement succeeded.

## The timeline behind an alert

The alert detail returns `timeline`: the newest 50 events from the same source in the 24 h context window, each with time, domain, severity, summary and the request line or caught query, redacted on the way out. It holds what watchers recorded, not every raw log line.

## Rate-limit budgets and new nginx zones

Every `limit_req` zone in `infra/nginx/locations.conf` has an entry in
`src/signals/traffic/rate-limit-budget.ts`; `traffic.spec.ts` fails when one is missing. A change that adds a
zone runs the watchdog tests too.

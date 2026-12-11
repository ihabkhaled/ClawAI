# claw-security-watchdog

AI-assisted security monitoring for the ClawAI production host. It watches server logs, network
traffic, nginx, containers, MCP, the Postgres/Redis/Mongo databases, TLS certs and known
vulnerabilities; runs AI models to analyze and safely verify suspicious events; and alerts an
admin through the dashboard and email.

It holds the shared skeleton (event bus, Mongo connection, auto-action flag, entrypoint), the watchers under
`src/watchers/<domain>/`, and the jobs around them: alerting, triage, dashboard, address profile, self-test and
retention. All documents: [service guide](../../docs/04-backend/service-guide-security-watchdog.md#watchdog-documents).

## How it runs

```bash
npm run dev          # hot reload (nodemon -> tools/dev/serve-dev.mjs)
npm run build        # compiles src/ to dist/ (TypeScript 7 + tsc-alias)
npm start             # node dist/main.js
npm test              # vitest run
npm run typecheck
npm run lint
```

It is its own Docker container (`Dockerfile`) and never talks to any other service's database.

## Own-database isolation

This service owns its own MongoDB — never shared with another service's Mongo, Postgres or
Redis instance. See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md) for
why, and why auto-action defaults to off.

## Environment variables

| Variable                           | Required          | Purpose                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WATCHDOG_MONGO_URI`               | Yes               | Full connection string to this service's own Mongo deployment, including the password from `WATCHDOG_MONGO_PASSWORD`. Never shared with another service. Read lazily — the process boots even if Mongo is briefly unreachable; `getMongoClient()` retries on the next call instead of caching a failed connection.                             |
| `WATCHDOG_MONGO_PASSWORD`          | Yes (infra)       | The password baked into `WATCHDOG_MONGO_URI` for this service's dedicated Mongo container. Generated once by the installer, never rotated by editing `.env` (it would orphan nothing stored, but any client caching the old URI would fail).                                                                                                   |
| `WATCHDOG_MONGO_DB`                | No                | Overrides the database name. Defaults to `claw_security_watchdog`.                                                                                                                                                                                                                                                                             |
| `WATCHDOG_AUTO_ACTION_ENABLED`     | No                | Must be the literal string `true` to turn on. Defaults to `false` — see "Auto-action safety default" below.                                                                                                                                                                                                                                    |
| `WATCHDOG_LOG_LEVEL`               | No                | `pino` log level. Defaults to `info`.                                                                                                                                                                                                                                                                                                          |
| `WATCHDOG_RETENTION_DAYS`          | No                | How old (days) a `watchdog_events`/`watchdog_findings`/`watchdog_actions` record must be before the retention job archives and deletes it. Defaults to `90`. See "Retention" below.                                                                                                                                                            |
| `WATCHDOG_RETENTION_BATCH_SIZE`    | No                | Max records archived and deleted per batch per pass. Defaults to `500`.                                                                                                                                                                                                                                                                        |
| `WATCHDOG_RETENTION_INTERVAL_MS`   | No                | How often the retention job runs a full pass. Defaults to `86400000` (24h).                                                                                                                                                                                                                                                                    |
| `WATCHDOG_OFFSITE_ARCHIVE_PATH`    | Yes in production | Base path the default offsite archiver writes under. Defaults to a local path — **not an offsite copy on its own**, see "Retention" below.                                                                                                                                                                                                     |
| `WATCHDOG_ALERTING_HTTP_PORT`      | No                | Port for this service's one combined HTTP server (`src/http/server.ts`) — self-protection's heartbeat, alerting's admin routes and admin-settings' admin routes are all mounted on it. Named for alerting, which picked it first; reused as the single port for the whole server rather than adding a second port env var. Defaults to `4100`. |
| `WATCHDOG_CAMPAIGN_WINDOW_MINUTES` | No                | How long a scan may stay quiet and still count as the same campaign. 1 to 1440, defaults to `10`; anything else means `10`.                                                                                                                                                                                                                    |

Added with attack outcomes, triage and the dashboard (all optional):

| Variable                          | Default              | Purpose                                                         |
| --------------------------------- | -------------------- | --------------------------------------------------------------- |
| `WATCHDOG_WEBHOOK_URL`            | unset                | Also send every message to this public https address            |
| `WATCHDOG_WEBHOOK_SECRET`         | unset                | Signs the webhook (HMAC-SHA256)                                 |
| `WATCHDOG_QUIET_HOURS_UTC`        | unset                | Such as `22-07`: holds the digest and weekly report             |
| `WATCHDOG_RENOTIFY_AFTER_MINUTES` | `60`                 | One reminder for an unread high alert; `0` is off               |
| `WATCHDOG_SELF_TEST_URL`          | unset                | Edge address for the self-test (prod compose: `https://nginx`)  |
| `WATCHDOG_SELF_TEST_INTERVAL_MS`  | `3600000`            | How often it runs, at least `60000`                             |
| `WATCHDOG_IP_DATABASE_FILE`       | unset                | Offline address ranges file                                     |
| `WATCHDOG_TOR_EXIT_FILE`          | unset                | Tor exit addresses file                                         |
| `WATCHDOG_PATH_SWEEP_THRESHOLD`   | `20`                 | `path-sweep`: distinct paths from one address                   |
| `WATCHDOG_PATH_SWEEP_WINDOW_MS`   | `300000`             | `path-sweep`: window                                            |
| `WATCHDOG_SLOW_SCAN_THRESHOLD`    | `5`                  | `slow-scan`: count                                              |
| `WATCHDOG_SLOW_SCAN_WINDOW_MS`    | `86400000`           | `slow-scan`: window                                             |
| `WATCHDOG_SLOW_SCAN_MIN_SPAN_MS`  | `3600000`            | `slow-scan`: must be spread over at least this                  |
| `WATCHDOG_ATTACK_MEMORY_MS`       | `900000`             | How long an attack is remembered for the "success after" checks |
| `WATCHDOG_LARGE_RESPONSE_BYTES`   | `1048576`            | `large-response-after-attack`: size                             |
| `WATCHDOG_LOGIN_PATHS`            | `/api/v1/auth/login` | Paths a `POST` signs in on, comma separated                     |

Every other variable (per watcher): [tuning guide](../../docs/08-runtime-devops/watchdog-tuning-guide.md).

No port is published to the host or the public network: this service's own Mongo and its one
combined HTTP server (`WATCHDOG_ALERTING_HTTP_PORT`) both bind only on the internal docker
network, per the comment in `Dockerfile`.

## How the pieces run together

`src/main.ts` is the one process boot: alongside the existing `src/watchers/<domain>/` auto-
discovery loop (unchanged — still a plain `readdir` over `src/watchers/`, never edited when a
watcher is added or removed), it now also starts this service's cross-cutting, non-watcher jobs
directly, each independently so one failing never stops another: retention, the self-test, alerting (with its own
listener turned off) and `http/server.ts#startWatchdogHttpServer()`, the one `node:http` server on
`WATCHDOG_ALERTING_HTTP_PORT`. It serves `GET /api/v1/health`, `GET /health/heartbeat`, `GET /health/public-check`, the admin API under
`/api/admin/watchdog/` (alerts, triage, suppressions, events, heartbeats, insights, actions, export, dashboard,
addresses: [explorer API](../../docs/04-backend/watchdog-explorer-api.md)) and `/watchdog/admin/*` (settings). nginx
routes only the admin API and the public check (`/api/v1/watchdog-check`, ok or not ok).

## Did the attack work? (outcome, alerts, guidance)

Every web-request finding records what the server answered: `refused-at-edge`, `rate-limited`, `refused`, `not-found`,
`redirected`, `served`, `server-error` or `unknown`. `unknown` is never treated as safe. A path-traversal or system-file request
that was served is an incident (`attack-served`) and mails at once. A refused one is low.

- Alerts: a served request and a refused one are never the same alert. Each alert keeps a count per outcome.
- One alert in full: `GET /api/admin/watchdog/alerts/:id` returns the request, the guidance for its kind and what else that
  address did.
- Guidance: one catalog (`src/catalog/`) feeds the dashboard, the email and the
  [detector catalog](../../docs/04-backend/watchdog-detector-catalog.md).
- One attack run is shown as one campaign; scans refused at the edge are grouped as background noise and never auto-closed.
- Limit: request bodies are not logged, so an attack inside a POST body is not seen.

Rules and reasons: [ADR-278](../../docs/13-adr/adr-278-watchdog-attack-outcome-and-grouping.md). API:
[explorer API](../../docs/04-backend/watchdog-explorer-api.md).

## Operations: outside check, exploit watch, deployments, posture, on call

`src/operations/` runs four scheduled jobs, all read-only:

- **Outside check** (6 h): ports, TLS, security headers and private files of the first `WATCHDOG_MONITORED_DOMAINS` entry, never
  any other host. Empty or not a plain host name turns it off.
- **Exploit watch** (15 min): a CVE seen being probed, matched against the versions we run (`inventory/package-lock.json` in the
  image, running images from the host collector).
- **Deployment markers** (1 min): `/deploy-state/history.log` (the repo's `.deploy/`, mounted read-only).
- **Posture score** (6 h): one record per month, with the reason for every point lost.

The dashboard pages are `on-call` and `posture`. Events export as CEF or OCSF. To check a local stack refuses recorded attack
shapes: `node tools/security/attack-replay.mjs --target=https://localhost`. Reasons and limits:
[ADR-284](../../docs/13-adr/adr-284-watchdog-looks-from-outside-and-says-what-needs-action.md).

## Signals: traps, sign-ins, secrets, bots, outbound

`src/signals/` raises its findings as ordinary events, so they email like every other alert:

- **Decoy traps**: a request for a fake file or admin page that nginx answers for this purpose.
- **Sign-ins**: guessed accounts and changed sessions, read from auth-service every 30 s.
- **Secret leaks**: our key shapes in logs, and on public pages when `WATCHDOG_SELF_TEST_URL` is set. The value is never kept.
- **Rate limits and bots**: who gets 429, and verified, fake or other automated clients.
- **Outbound**: a container reaching a new host within 10 minutes of an attack (needs the host collector).

Admin page `signals`. Thresholds and limits:
[ADR-283](../../docs/13-adr/adr-283-watchdog-sets-traps-and-watches-sign-ins-secrets-bots-and-outbound-traffic.md).

## Auto-action safety default

`src/shared/feature-flags.ts` exports `WATCHDOG_AUTO_ACTION_ENABLED`, hard-defaulted to `false`.
A watcher that decides an event is a `confirmed-threat` must check this flag before taking any
remediation step (stopping a container, banning an IP, rotating a credential, …) and must treat
it as `false` whenever it is unset or set to anything other than the literal string `true`. This
is deliberate: a model-driven false positive must never be able to act on production on its own.
See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md).

## Automatic block and AI advice (ADR-282)

The one exception to the flag above: `src/response/` blocks a confirmed attacker for 24 hours (database switch, on by
default). It writes `/block-outbox/requests.json`; the host service `claw-watchdog-blocker` applies it. `src/ai-alerts/`
explains alerts with a model (off by default, redacted) and can never cause a block. Alert e-mails
print that explanation when there is one, waiting at most 10 seconds for it.

That model call uses no credit or quota ([ADR-290](../../docs/13-adr/adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md)):

- Only the timer and the before-e-mail step make it. No HTTP route runs it.
- At most 3 calls a minute and 30 an hour, fixed in code and counted in Mongo. Failed calls count.
- Any chat provider with an OpenAI-compatible endpoint, over `https` only. A new model is checked against
  connector-service when saved (`400 AI_MODEL_UNKNOWN`, `503 AI_CATALOG_UNAVAILABLE`).
  [ADR-282](../../docs/13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md) ·
  [runbook](../../docs/11-runbooks/runbook-watchdog-auto-block.md).

## Retention (90 days + one offsite copy, before any delete)

`src/retention/` is a scheduled job, independent of any watcher: it reads `watchdog_events`,
`watchdog_findings` and `watchdog_actions` and, for records older than `WATCHDOG_RETENTION_DAYS`
(default 90), archives each batch offsite **first**, and only deletes that exact batch once the
archive write is confirmed. A batch whose archive write fails or rejects is never deleted — the job
aborts that collection's pass for the run, and the same records are picked up again on the next
scheduled pass, since nothing about them changed. This is proven with fakes in
`src/retention/__tests__/retention-job.test.ts` (no real Mongo needed): an archiver that always
fails results in zero deletes, across every collection, every time.

The "offsite immutable copy" sink is pluggable (`OffsiteArchiver` in `src/retention/types.ts`), not
tied to one cloud provider. The shipped default, `LocalFilesystemOffsiteArchiver`
(`src/retention/offsite-archiver.ts`), writes a gzip-compressed, create-only JSONL batch file per
collection under `WATCHDOG_OFFSITE_ARCHIVE_PATH`, with a sha256 checksum of the batch recorded in
the result. **This default is a dev/test stopgap, not an offsite copy** — production must either
point `WATCHDOG_OFFSITE_ARCHIVE_PATH` at a path that is itself synced off this host, or supply a
real `OffsiteArchiver` implementation (S3/GCS/Backblaze B2/…) via `startRetentionScheduler`'s
`overrides.archiver`. See
[`docs/08-runtime-devops/security-watchdog-infra.md`](../../docs/08-runtime-devops/security-watchdog-infra.md)
and [`docs/11-runbooks/runbook-security-watchdog-setup.md`](../../docs/11-runbooks/runbook-security-watchdog-setup.md)
for the exact steps, and [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md)
for why it is built this way.

Retention is not a `src/watchers/<domain>` directory (it prunes all three collections at once), so `src/main.ts` starts
it by name.

## Adding a new watcher

1. Create `src/watchers/<your-domain>/index.ts` (one directory per subsystem — `log/`, `network/`,
   `nginx/`, `container/`, `mcp/`, `db-postgres/`, `db-redis/`, `db-mongo/`, `cert/`, `vuln/`, …).
2. Export a `start()` function (sync or async; it may return a value, which is ignored):

   ```ts
   export async function start(): Promise<void> {
     // register timers, subscribe to a log tailer, open a watch stream, etc.
   }
   ```

3. Call `emitWatchdogEvent` from `../../shared/event-bus.js` whenever you detect something:

   ```ts
   import { emitWatchdogEvent } from '../../shared/event-bus.js';

   emitWatchdogEvent({
     id: crypto.randomUUID(),
     domain: 'nginx',
     severity: 'suspicious',
     source: 'nginx-access-log',
     detectedAt: new Date().toISOString(),
     summary: 'repeated 401s from one IP in under a minute',
     rawEvidence: { ip: '203.0.113.7', count: 42 },
   });
   ```

   `emitWatchdogEvent` never throws and never blocks on Mongo: it queues the event in memory and
   persists it to the `watchdog_events` collection in the background, retrying if Mongo is briefly
   down. Your watcher's detection loop must never crash because of it.

4. **Do not edit `src/main.ts`.** On every boot it lists the directories under `src/watchers/`
   (`fs.readdir`, not a hardcoded list) and, for each one that exports a `start()` function,
   imports and calls it. A directory with no `start()` export is skipped with a warning, not an
   error. One watcher throwing during its own `start()` is caught and logged — it never stops the
   others from starting.
5. Read and persist through `src/shared/mongo-client.ts` only (`getWatchdogEventsCollection()`,
   `getWatchdogFindingsCollection()`, `getWatchdogActionsCollection()`) — never open your own Mongo
   connection. It is a lazy singleton: the first caller (of any watcher) triggers the connect.
6. Add your own tests, lint and typecheck clean, and your own coverage — `vitest.config.ts`
   excludes `src/watchers/**` from this workspace's coverage report because each subsystem owns
   its own.

## Files in this skeleton

- `src/shared/event-bus.ts` — `WatchdogDomain`, `WatchdogEvent`, `emitWatchdogEvent`. The only
  contract watchers depend on to report a finding.
- `src/shared/mongo-client.ts` — the lazy singleton `MongoClient` and the three collection
  getters (`watchdog_events`, `watchdog_findings`, `watchdog_actions`).
- `src/shared/feature-flags.ts` — `WATCHDOG_AUTO_ACTION_ENABLED`.
- `src/shared/logger.ts` — the one place this service imports `pino` directly; every other module
  imports `logger` from here (rules/13: third-party libraries are wrapped).
- `src/main.ts` — the glob-and-start entrypoint described above.
- `src/retention/` — the 90-day retention + offsite-archive-before-delete job described above.
  Started by `src/main.ts` alongside the watcher loop (see "How the pieces run together" above).
- `src/http/` — the one combined `node:http` server (`server.ts#startWatchdogHttpServer`) started
  by `src/main.ts`; see "How the pieces run together" above.
- `src/watchers/` — each subsystem agent's own directory, auto-discovered by `src/main.ts`.

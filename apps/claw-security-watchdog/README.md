# claw-security-watchdog

AI-assisted security monitoring for the ClawAI production host. It watches server logs, network
traffic, nginx, containers, MCP, the Postgres/Redis/Mongo databases, TLS certs and known
vulnerabilities; runs AI models to analyze and safely verify suspicious events; and alerts an
admin through the dashboard and email.

This workspace is the **shared skeleton only** — the event bus, the Mongo connection, the
auto-action safety flag and the entrypoint that starts every watcher. It implements no watcher
logic itself. Each subsystem (log watching, network, nginx, containers, MCP, the three database
watchers, cert expiry, vulnerability scanning, the dashboard/email alerting) is a separate, parallel
piece of work that lands as its own directory under `src/watchers/`.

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

| Variable                         | Required          | Purpose                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WATCHDOG_MONGO_URI`             | Yes               | Full connection string to this service's own Mongo deployment, including the password from `WATCHDOG_MONGO_PASSWORD`. Never shared with another service. Read lazily — the process boots even if Mongo is briefly unreachable; `getMongoClient()` retries on the next call instead of caching a failed connection.                             |
| `WATCHDOG_MONGO_PASSWORD`        | Yes (infra)       | The password baked into `WATCHDOG_MONGO_URI` for this service's dedicated Mongo container. Generated once by the installer, never rotated by editing `.env` (it would orphan nothing stored, but any client caching the old URI would fail).                                                                                                   |
| `WATCHDOG_MONGO_DB`              | No                | Overrides the database name. Defaults to `claw_security_watchdog`.                                                                                                                                                                                                                                                                             |
| `WATCHDOG_AUTO_ACTION_ENABLED`   | No                | Must be the literal string `true` to turn on. Defaults to `false` — see "Auto-action safety default" below.                                                                                                                                                                                                                                    |
| `WATCHDOG_LOG_LEVEL`             | No                | `pino` log level. Defaults to `info`.                                                                                                                                                                                                                                                                                                          |
| `WATCHDOG_RETENTION_DAYS`        | No                | How old (days) a `watchdog_events`/`watchdog_findings`/`watchdog_actions` record must be before the retention job archives and deletes it. Defaults to `90`. See "Retention" below.                                                                                                                                                            |
| `WATCHDOG_RETENTION_BATCH_SIZE`  | No                | Max records archived and deleted per batch per pass. Defaults to `500`.                                                                                                                                                                                                                                                                        |
| `WATCHDOG_RETENTION_INTERVAL_MS` | No                | How often the retention job runs a full pass. Defaults to `86400000` (24h).                                                                                                                                                                                                                                                                    |
| `WATCHDOG_OFFSITE_ARCHIVE_PATH`  | Yes in production | Base path the default offsite archiver writes under. Defaults to a local path — **not an offsite copy on its own**, see "Retention" below.                                                                                                                                                                                                     |
| `WATCHDOG_ALERTING_HTTP_PORT`    | No                | Port for this service's one combined HTTP server (`src/http/server.ts`) — self-protection's heartbeat, alerting's admin routes and admin-settings' admin routes are all mounted on it. Named for alerting, which picked it first; reused as the single port for the whole server rather than adding a second port env var. Defaults to `4100`. |

No port is published to the host or the public network: this service's own Mongo and its one
combined HTTP server (`WATCHDOG_ALERTING_HTTP_PORT`) both bind only on the internal docker
network, per the comment in `Dockerfile`.

## How the pieces run together

`src/main.ts` is the one process boot: alongside the existing `src/watchers/<domain>/` auto-
discovery loop (unchanged — still a plain `readdir` over `src/watchers/`, never edited when a
watcher is added or removed), it now also starts this service's cross-cutting, non-watcher jobs
directly, each independently so one failing never stops another: `retention/index.ts#start()`
(the 90-day retention scheduler), `alerting/index.ts#start({ startHttpServer: false })` (the
findings watcher and digest scheduler, with its own standalone HTTP listener turned off), and
`http/server.ts#startWatchdogHttpServer()` — the one real `node:http` server for the whole
service. That combined server mounts, in order, `GET /health/heartbeat` (self-protection),
`/api/admin/watchdog/alerts*` (alerting, via the same `handleWatchdogAlertingRequest` dispatcher
its own standalone server uses) and `/watchdog/admin/*` (admin-settings' existing route table,
unchanged). All three previously had mountable HTTP handling that nothing bound to a socket;
now exactly one socket, on `WATCHDOG_ALERTING_HTTP_PORT`, serves all three.

## Auto-action safety default

`src/shared/feature-flags.ts` exports `WATCHDOG_AUTO_ACTION_ENABLED`, hard-defaulted to `false`.
A watcher that decides an event is a `confirmed-threat` must check this flag before taking any
remediation step (stopping a container, banning an IP, rotating a credential, …) and must treat
it as `false` whenever it is unset or set to anything other than the literal string `true`. This
is deliberate: a model-driven false positive must never be able to act on production on its own.
See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md).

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

Retention is not a `src/watchers/<domain>` directory — it prunes all three collections at once, it
is not a per-domain watcher — so `main.ts`'s glob-and-start loader does not pick it up. Call
`start()` from `src/retention/index.ts` from wherever the top-level bootstrap starts this service's
other cross-cutting background jobs (self-protection, auto-action).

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

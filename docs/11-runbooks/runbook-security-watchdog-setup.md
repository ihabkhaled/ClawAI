# Runbook — stand up `claw-security-watchdog` fresh

## When this applies

You are installing or re-installing the security watchdog service — the always-on monitor the
2026-11-27 incident (`docs/security/incident-2026-11-27-open-ports-and-signup-farm.md`) led to.
This covers a fresh dev setup and, where it differs, a production install.

**Status (2026-12-06): deployed to production, least privilege.** The compose, installer and `.env` manifest wiring has landed; see [security-watchdog-infra.md](../08-runtime-devops/security-watchdog-infra.md) for what is live and what is idle. Production order: `.env` values (`scripts/ensure-prod-env.sh`), start `claw-mongo-security-watchdog` once, deploy, check `docker ps` shows `claw-security-watchdog` healthy.

## 1. Generate this service's own Mongo credentials

Never reuse another service's Mongo password or container. Generate a fresh one, the same way the
installer generates every other service's database password (CSPRNG, 24+ characters):

```bash
openssl rand -base64 32 | tr -d '=+/' | cut -c1-32   # WATCHDOG_MONGO_PASSWORD
```

Set:

```bash
WATCHDOG_MONGO_PASSWORD=<generated above>
WATCHDOG_MONGO_URI=mongodb://watchdog:${WATCHDOG_MONGO_PASSWORD}@mongo-security-watchdog:27017/claw_security_watchdog?authSource=admin
WATCHDOG_MONGO_DB=claw_security_watchdog
```

**Dev:** a local Mongo container with that user/password is enough — this service does not share
the monorepo's existing `mongo:7` container (`claw-mongo`), it needs its own, even in dev, so a
bug in one watcher can never read another service's audit/client-logs/server-logs data.

**Production:** once the compose wiring lands (`docker-compose.prod.databases.yml` gains a
`mongo-security-watchdog` service — see `security-watchdog-infra.md`), follow
[`add-a-service-to-production.md`](add-a-service-to-production.md)'s order: `.env` values first,
then start the database container once, then deploy. Back the generated password up the same way
every other production database password is backed up (`scripts/rotate-db-passwords.sh`'s backup
convention) — never rotate it by hand-editing `.env` afterward.

## 2. Set the remaining env vars

| Variable                         | Dev default                                                   | Production                                                                           |
| -------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `WATCHDOG_AUTO_ACTION_ENABLED`   | unset (off)                                                   | leave unset (off) until an admin-approval flow exists on the dashboard — see ADR-274 |
| `WATCHDOG_LOG_LEVEL`             | `debug` (optional)                                            | `info`                                                                               |
| `WATCHDOG_RETENTION_DAYS`        | unset (defaults to `90`)                                      | unset, unless the owner wants a different window                                     |
| `WATCHDOG_RETENTION_BATCH_SIZE`  | unset (defaults to `500`)                                     | unset unless a very large backlog needs smaller batches                              |
| `WATCHDOG_RETENTION_INTERVAL_MS` | unset (defaults to 24h)                                       | unset, or lower for faster manual testing of a retention pass                        |
| `WATCHDOG_OFFSITE_ARCHIVE_PATH`  | a scratch directory, e.g. `./.local/watchdog-offsite-archive` | **a real offsite target — see step 4**                                               |

## 3. Run it

```bash
cd apps/claw-security-watchdog
npm run dev          # hot reload against a local Mongo
npm test             # vitest run — proves retention's archive-before-delete rule with fakes, no real Mongo needed
npm run typecheck
npm run lint
```

With zero directories under `src/watchers/`, `main.ts` boots with a warning and does nothing else
— that is expected until a watcher subsystem lands. The retention module does not live under
`src/watchers/` (it is not a per-domain watcher), so it is not started by `main.ts`'s loader yet
either; see `src/retention/index.ts`'s `start()` doc comment for how whoever wires the top-level
bootstrap for cross-cutting jobs should call it.

To exercise retention manually against a real local Mongo:

```ts
import { start } from './src/retention/index.js';
start(); // runs one pass immediately, then on WATCHDOG_RETENTION_INTERVAL_MS
```

## 3b. Production host inputs (before the first `up`)

The compose file mounts `/var/log/claw-nginx` and `/var/log/auth.log` read-only. Check on the host first, or Docker creates a root-owned directory and the log watchers stay blind:

```bash
ls -ld /var/log/claw-nginx            # must exist (made with claw-nginx-logtap.service)
ls -l /var/log/auth.log               # root/syslog:adm 640, the container joins group 4
```

After logrotate replaces `auth.log` the single-file mount is stale: `docker restart claw-security-watchdog` (or add it as a logrotate `postrotate`). Details: `docs/08-runtime-devops/security-watchdog-infra.md`, "Read-only host inputs".

## 4. Pointing the offsite archiver at real storage (production)

The shipped default (`LocalFilesystemOffsiteArchiver`) is a dev/test stopgap — it writes gzip
JSONL batch files to `WATCHDOG_OFFSITE_ARCHIVE_PATH`, which is NOT offsite by itself. Before this
service holds real data for 90 days, do one of:

- **Simplest:** point `WATCHDOG_OFFSITE_ARCHIVE_PATH` at a directory that is itself synced off this
  host — a mounted bucket (`s3fs`, `rclone mount`), an NFS/SMB mount, or a path an existing backup
  job already picks up on its own schedule.
- **More work, more control:** implement a real `OffsiteArchiver` (one method: `archiveBatch`) that
  uploads to S3/GCS/Backblaze B2/etc., and pass it as `overrides.archiver` to
  `startRetentionScheduler` (`src/retention/retention-scheduler.ts`). No change to the retention
  job itself is needed either way.

Either way, verify it once by hand: force a short retention window
(`WATCHDOG_RETENTION_DAYS=0` temporarily, with test data only, never on a real database), run one
pass, and confirm an archive file lands at the configured target _and_ the corresponding Mongo
documents are gone — in that order. Then revert the env var.

## 5. The external heartbeat watcher (self-protection — endpoint built, not yet reachable)

The approved self-protection design (2026-12-05 owner Q&A — no second server) is: this service
exposes `GET /health/heartbeat`, backed by a tamper-evident hash chain of every `WatchdogEvent` and
`watchdog_actions` entry (`src/self-protection/hash-chain.ts`), self-throttled and self-fail2ban'd
instead of requiring a bearer token. **That HTTP endpoint is built and unit-tested**
(`src/self-protection/heartbeat-endpoint.ts`, mounted by `src/http/server.ts`) but is not yet
reachable from anywhere outside the host: no compose/nginx wiring has landed yet (step above), and
that wiring must also resolve a real open question before an external checker can poll it — the
heartbeat endpoint currently shares a socket with the ADMIN-only alerting and admin-settings
routes (`WATCHDOG_ALERTING_HTTP_PORT`), so publishing the whole port would expose those too; the
fix is a single-path nginx route for `/health/heartbeat` alone, not publishing the port. Once that
wiring ships:

1. Open a free account at an external uptime checker (UptimeRobot or cron-job.org — either is
   fine; the point is that it is not hosted on this server or this account's own infrastructure).
   This is the operator's own action; no script in this repo can do it.
2. Add a new monitor pointed at `https://<this host's address>/health/heartbeat`, on whatever
   interval the checker allows (UptimeRobot's free tier: 5 minutes).
3. Configure the checker's alert to the owner's email (and, if available, a second channel — SMS,
   a messaging webhook) so a silence is noticed from outside this host.
4. Confirm the endpoint's response distinguishes "healthy" from "a watcher went silent" from "the
   hash chain itself failed to verify" (`HeartbeatHealthResult` in `src/self-protection/types.ts`)
   — the checker should alert on anything other than a 200 with `healthy: true`.

Until the infra wiring and an external monitor both land, this service has no self-protection
against being silently disabled on its own host beyond ordinary container health checks. Do not
claim this step is done in any status report before a real external monitor is pointed at the
endpoint in production.

## Rollback

This service owns nothing another service depends on yet (no watcher publishes an event another
service consumes, no watcher calls another service's `/internal/*`). Stopping or removing its
container and its Mongo volume has no blast radius beyond losing its own history — which is exactly
why the offsite archive in step 4 matters before this is relied on for anything real.

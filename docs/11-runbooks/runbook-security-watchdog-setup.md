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

**Production:** the database is `mongo-security-watchdog` in `docker-compose.prod.databases.yml`. Follow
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

`main.ts` starts every watcher under `src/watchers/`, then retention, the self-test, alerting and the HTTP server. A
retention pass runs at start and then every `WATCHDOG_RETENTION_INTERVAL_MS`.

## 3b. Production host inputs (before the first `up`)

The compose file mounts `/var/log/claw-nginx` and `/var/lib/claw-watchdog-host` read-only. Check on the host first, or Docker creates a root-owned directory and the log watchers stay blind:

```bash
ls -ld /var/log/claw-nginx            # must exist (made with claw-nginx-logtap.service)
ls -l /var/log/auth.log               # root/syslog:adm 640; the host collector copies it
sudo bash infra/host/install-watchdog-collector.sh   # writes /var/lib/claw-watchdog-host/auth.log (root:adm 640)
```

The sign-in log is read from the collector's copy, so a logrotate needs no action. Details: `docs/08-runtime-devops/security-watchdog-infra.md`, "Read-only host inputs".

## 4. Pointing the offsite archiver at real storage (production)

The shipped default (`LocalFilesystemOffsiteArchiver`) is a dev/test stopgap — it writes gzip
JSONL batch files to `WATCHDOG_OFFSITE_ARCHIVE_PATH`, which is NOT offsite by itself. On production the
nightly [backup](runbook-backups.md), once installed, uploads that folder and the watchdog database to Google Drive,
encrypted. Without that backup, before this service holds real data for 90 days, do one of:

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

## 5. The outside check on the watchdog itself

`https://claw-ai.co/api/v1/watchdog-check` answers one thing
([ADR-285](../13-adr/adr-285-watchdog-guards-itself-and-publishes-only-ok-or-not-ok.md)):

| Answer             | Meaning                                                                        |
| ------------------ | ------------------------------------------------------------------------------ |
| `200 {"ok":true}`  | Every watcher is reporting, the event hash chain verifies and is being written |
| `503 {"ok":false}` | One of those is false, or the service could not find out                       |
| `429`              | Asked too often (nginx allows 12 a minute per address, burst 10)               |
| `502`, no answer   | The watchdog or the edge is down                                               |

It never says which watcher or why. For that, ask on the server:

```bash
docker exec claw-security-watchdog node -e "fetch('http://127.0.0.1:4100/health/heartbeat').then(r=>r.text()).then(console.log)"
```

`reason` names the silenced watcher, the broken chain entry, or says events are not being added to the chain. A watcher
that is idle by design (no input configured) counts as alive. For 10 minutes after a start, a watcher that has not
reported yet is not counted against it.

**Who checks it.** The `watchdog` job of `.github/workflows/uptime-check.yml` (six tries, two minutes apart). GitHub runs
that schedule late, so it is a backstop.

**For an alarm within minutes (owner, once, free; not done by any script):** at an outside service such as UptimeRobot or
Better Stack add a monitor. Type: keyword, URL `https://claw-ai.co/api/v1/watchdog-check`, alert when the text
`"ok":true` is missing, every 5 minutes, alert to an address that does not depend on this server.

### If `db-postgres` is reported silenced

Before 2026-12-18 a Postgres connect that timed out (a busy host during a deploy) never settled, so the watcher hung and
stopped reporting until the container restarted (seen on production 2026-12-17 22:21 UTC; the uptime check went red).
The connect now fails and the next pass reconnects. If it is silenced again, check that every `WATCHDOG_POSTGRES_URL`
host answers on 5432 from inside the container, then `docker restart claw-security-watchdog` and report it as a new bug.

### If the hash chain is reported broken

Treat it as tampering first: read `reason` above, and compare the named `seq` in `watchdog_log_chain` with the events
and the server's logins around that time. A broken chain is never repaired or pruned by the service. Only after the cause
is understood, start a new chain by dropping **both** collections, then restart the container:

```bash
# in the watchdog's own Mongo (mongo-security-watchdog), in the watchdog database
db.watchdog_log_chain.drop()
db.watchdog_log_chain_marks.drop()
```

Dropping only the first one keeps the check failing, because the marks still say how far the chain had got.

## 6. Turn on the self-test

The watchdog sends a harmless marked request through nginx and checks that nginx refused it and that the watchdog saw it
in the log.

- Production compose turns it on (`WATCHDOG_SELF_TEST_URL` defaults to `https://nginx`). Setting the variable to empty
  in `.env` turns it off. Development has it off.
- It needs the internal certificate to list the name `nginx` (`scripts/install-tls.sh` does).
- First run a minute after start, then every `WATCHDOG_SELF_TEST_INTERVAL_MS` (1 hour).
- Three failures in a row send one email (and webhook message) at once, without waiting for the digest.

Check: the Dashboard page shows **Watchdog self-test: Passed** a few minutes after a deploy. If it shows **Failed**, the
monitoring-gap alert from `watchdog-self-test` names the half that failed:

| Failed half    | Meaning                             | Check                                                                       |
| -------------- | ----------------------------------- | --------------------------------------------------------------------------- |
| `edge-refusal` | nginx did not answer 404            | the URL, the certificate, that nginx is up and has the current config       |
| `detection`    | the request was not seen in the log | `claw-nginx-logtap.service` on the host, the log mount, the Heartbeats page |

## 7. Send alerts to a webhook (optional)

In `.env`:

```bash
WATCHDOG_WEBHOOK_URL=https://<your receiver>
WATCHDOG_WEBHOOK_SECRET=<a long random value>
```

The address must be https and public; redirects are not followed and the answer must be 2xx. A message no channel
accepted is retried for about five and a half hours. The body is JSON. Verify it
with `x-claw-signature` (`sha256=` HMAC of `<x-claw-timestamp>.<body>` with the secret). Recreate the container after
changing `.env`. Related: `WATCHDOG_QUIET_HOURS_UTC`, `WATCHDOG_RENOTIFY_AFTER_MINUTES`
([tuning guide](../08-runtime-devops/watchdog-tuning-guide.md)).

## 8. Install the address database (optional)

Without it the address page shows no country or network. Put the files in `/var/lib/claw-watchdog-ip` on the host; the
compose files already mount it. Commands: [address database](../08-runtime-devops/watchdog-address-database.md).

## 9. After a deploy that changes nginx or the fail2ban filters

1. **nginx must have been recreated** if its config changed: it mounts single files, so a reload can keep the old one.
   `scripts/deploy-prod.sh` checks and recreates it. To check by hand:
   [stale nginx config](runbook-nginx-stale-config.md). Then confirm a new log line contains `rid=`.
2. **fail2ban filters are not installed by the deploy.** On the host:

```bash
cd /srv/clawai
sudo bash infra/host/install-fail2ban-rules.sh --check
sudo bash infra/host/install-fail2ban-rules.sh --admin-ip "${SSH_CLIENT%% *}"
```

The same command installs the helper that applies the watchdog's blocks:
[auto-block runbook](runbook-watchdog-auto-block.md).

The old filters keep matching the new log lines, so nothing stops banning between the deploy and this step. Details:
[host hardening, section 3](runbook-production-host-hardening.md).

## Rollback

This service owns nothing another service depends on yet (no watcher publishes an event another
service consumes, no watcher calls another service's `/internal/*`). Stopping or removing its
container and its Mongo volume has no blast radius beyond losing its own history — which is exactly
why the offsite archive in step 4 matters before this is relied on for anything real.

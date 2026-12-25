# Runbook: uploads refused — virus scanner (ClamAV) unreachable

## Symptom

- Users see **"The virus scanner is restarting. Please try again in a minute."**
  (API: HTTP 503, `code: ANTIVIRUS_UNAVAILABLE`).
- Before 2026-09-25 the same outage read "File rejected by security checks:
  antivirus_scan: scan_error: connect ECONNREFUSED <ip>:3310" — the raw socket
  error, internal IP included. That text no longer reaches users or logs.
- file-service `/api/v1/health` shows `"clamav": "down"` and `status: "degraded"`.

Port 3310 is clamd (ClamAV). File-service fails closed on purpose: no scan, no
file. It never accepts an unscanned upload.

**Since ADR-262 (2026-12-03) the same outage also refuses** reading a document (`POST /files/extract-text`), reading audio or
video (`POST /files/transcribe-text`, 503 `ANTIVIRUS_UNAVAILABLE`, nothing held), live audio chunks (`transcribe-chunk`, 503),
hosted pages (`POST /artifacts`, 503) and every other service's scan (`POST /internal/files/scan`, 503; plugin imports, drive
uploads and Live audio fail with it). A link recording read for research (`transcribe-media`) answers `200 REFUSED` with reason
`SCANNER_UNAVAILABLE` and nothing spent. Recovery is the same: bring clamd back and retry; nothing was parsed or stored. And
**file-service refuses to boot in production with `CLAMAV_ENABLED=false`**: if it restarts in a loop with that message, remove the
line from the production `.env` (the default is on), do not turn the check off.

This runbook is about the `clamav` container of file-service (chat attachments and file uploads). Highlight Studio's
uploaded videos are scanned by a different, isolated container, `highlight-clamav` (ADR-259): when THOSE uploads end
"we could not scan the file right now", use [runbook-highlight-worker](runbook-highlight-worker.md), "Scanner symptoms".
The two do not share a database, a network or a failure: one can be down while the other is healthy. The status page
shows them apart: **Antivirus scanner (ClamAV)** is this one, **Video upload scanner (ClamAV)** the other.

## What file-service does on its own (2026-09-25)

`ClamavClient.scan` (`apps/claw-file-service/src/infrastructure/clamav/`)
retries transient socket errors (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`,
`EPIPE`, `EHOSTUNREACH`, `ENOTFOUND`, `EAI_AGAIN`, closed-without-reply) with
exponential backoff (1 s, 2 s, 4 s, 8 s cap) up to **90 s**
(`CLAMAV_SCAN_DEADLINE_MS`) — long enough for a restarted clamd to load its
database. So a short clamd restart only makes uploads slow, not failed. After
the deadline the upload fails closed with `ANTIVIRUS_UNAVAILABLE`, and for the
next 30 s (`CLAMAV_FAIL_FAST_WINDOW_MS`) scans try once instead of waiting 90 s
each (an archive with 100 entries must not hold a request for 100 × 90 s).

Log line format (host-free, socket error code only; numbers illustrative):

```
WARN  [ClamavClient] scan: clamd unreachable (ECONNREFUSED), attempt 3, retrying in 4000 ms (3012/90000 ms)
LOG   [ClamavClient] scan: clamd answered after 7 attempts (41230 ms)
ERROR [ClamavClient] scan: FAIL CLOSED — clamd unreachable (ECONNREFUSED) after 15 attempts in 90000 ms
```

nginx's `/api/v1/files` location has `proxy_read_timeout 150s` so the 90 s
wait is not cut into a 504. Keep it above the deadline.

## Cause seen in production (2026-09-24 / 25)

The host ran short of memory (deploy builds + unintended scraper sidecars) and
the kernel OOM-killed `clamd` (~1 GB resident, so always the biggest target).
The `clamav/clamav-debian` image's `/init` ends in `exec tail -f /dev/null`, so
the container stayed "running" and `restart: unless-stopped` never fired —
Docker does not restart a merely _unhealthy_ container. Uploads failed for ~10
hours on 2026-09-24.

## Daily blip after the signature reload (observed 2026-12-03)

`freshclam` checks once a day, timed from container start. When clamd then loads a new database, the status page can
show the scanner down for one 5-minute bucket: one failed 15 s sample marks the whole bucket
(`PROMQL_FAILING_BUCKETS`). Seen every day from 11-29 to 12-03, with no restart, OOM kill or refused upload; two
uploads made during the 12-02 window returned 201. `ConcurrentDatabaseReload` is already `yes`. Likely cause
(inference, not proven): clamd was mostly swapped out and paging it back in outlasted the 2 s PING. An older reload on
11-25 took about 7 minutes. A buffered upload retries for 90 s; the streaming scan does not retry. Only memory
headroom removes the stall. Do not restart `clamav` for a single bucket that has already recovered.

## Reload grace and the alert rules (2026-12-12)

- **Grace.** A failed PING within 20 s of the last PONG is still reported up, and a stream scan retries a refused connection
  for 10 s before it reads a byte, so the daily reload neither turns the status page red nor refuses a recording sent at that
  moment. A clamd that stays gone past the grace is reported down and every scan still fails closed.
- **Alert rules** (`infra/prometheus/rules/scanner.rules.yml`, unit tests `infra/prometheus/rule-tests/scanner.rules.test.yml`,
  `tools/__tests__/scanner-alert-rules.test.mjs`): `ClawVirusScannerDown` (probe 0 for 10 min, file-service and Highlight),
  `ClawVirusScannerSignaturesOld` (30 min) and `ClawVirusScansFailing` (more than half of at least 3 scans in 15 min ended
  `unavailable` or `unexpected`, for 10 min). They show on Prometheus `/alerts`; there is no Alertmanager, the operator mail is
  still health-service's (ADR-268). A rule that fires = look at `claw_file_antivirus_scans_total` by outcome first: `unexpected`
  means clamd answered oddly (config), `unavailable` means no answer.

## Diagnose

```bash
docker exec claw-file-service wget --no-check-certificate -qO- https://localhost:4006/api/v1/health
docker inspect claw-clamav --format '{{.State.Health.Status}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}'
docker stats --no-stream claw-clamav        # ~1 GB = clamd alive; ~25 MB = clamd dead
docker exec claw-file-service node -e "const s=require('net').connect(3310,'claw-clamav',()=>s.write('zPING\\0'));s.on('data',d=>{console.log(d.toString());s.end()});s.on('error',e=>console.log(e.message))"
docker logs claw-file-service 2>&1 | grep ClamavClient | tail
```

`PONG` means clamd answers. file-service's `/health` does the same PING (2 s
timeout) and reports `services.clamav` as `up` / `down` / `disabled`.

Where it shows up without a shell:

- **Mail to `CONTACT_EMAIL_TO`** (ADR-268): "ClawAI ALERT: Upload virus scanner (file-service ClamAV)" after 10 minutes
  down, once per incident, and "ClawAI recovered: ..." after 10 minutes up. The daily blip below never mails. No mail
  while the scanner is down: `docker logs claw-health-service | grep 'scanner alert'` (`NOT mailed` = SMTP or
  `CONTACT_*`), and `redis-cli get claw:health:scanner-alert:clamav` (`sent|<start>` = already mailed). To be mailed
  again for the same outage, delete that key and restart health-service.
- **Admin → Observability → Service status**: the **Antivirus scanner (ClamAV)**
  row (`StatusComponent.ANTIVIRUS`), with 24 h / 7 d / 30 d uptime and incidents.
- **health-service** `/api/v1/health`: a `clamav` row (derived from file-service's
  body via `DEPENDENCY_PROBES`; no row = not measured).
- **Prometheus**: `claw_service_up{service="clamav"}` (0 = down). E.g.
  `min_over_time(claw_service_up{service="clamav"}[1h])`.

## Fix

- Immediate: `docker restart claw-clamav`, wait for `healthy` (clamd loads its
  database in ~1 min), re-run the PING above.
- Already in both `docker-compose.{dev,prod}.databases.yml`:
  - **Watchdog.** The ClamAV service wraps `/init` in a loop that exits once
    `clamdscan --ping 5:2` fails, so the restart policy brings clamd back.
    Proven on dev by `kill -9` of clamd: restarted in ~50 s, returned `healthy`.
  - **`oom_score_adj: -900`.** Under memory pressure the kernel now reclaims
    from other, self-restarting containers before clamd. Not `-1000`: clamd
    must stay killable if it is itself the leak.
- A compose change to a database-file service is applied with
  `./scripts/claw.sh --prod db:up` (recreates only changed containers). `clamav` itself is also recreated by a release
  that changes it (below).
- Check the setting took: `docker inspect claw-clamav --format '{{.HostConfig.OomScoreAdj}}'` → `-900`.

## The image and the configuration (2026-12-03, ADR-262)

The `clamav` service is no longer the floating `clamav/clamav-debian:stable` with the image's defaults. It runs
`clamav/clamav-debian:1.5.5@sha256:cae7b04f62d6...` (ClamAV 1.5.5, the multi-arch index digest; production ran 1.5.3; the same image as `highlight-clamav`; a test fails when the two
differ) and reads `infra/clamav-fileservice/clamd.conf`, mounted as a read-only DIRECTORY at `/etc/claw-clamd` and copied
over `/etc/clamav/clamd.conf` by the container's command before `/init` starts. The file raises the three size limits to
2147483647, sets `AlertExceedsMax yes` and `MaxScanTime 600000`: without them clamd answers `OK` for an archive member it
skipped (a member above 100 MiB), and file-service reads `OK` as clean. The healthcheck, watchdog, `oom_score_adj` and the
signature volume are unchanged.

**Repinned 2026-12-24.** Upstream rebuilt tag `1.5.5` (the same ClamAV 1.5.5, a rebuilt Debian base: the trivy 0.77.0
scan went from 11 fixable HIGH findings to none). The pin moved from index `5d5e5c417136...` to `cae7b04f62d6...` in all
compose files. Proven first on throwaway containers with both configurations, each on an empty volume and on a copy of an
existing signature volume: ready in about 20 s, `PONG`, EICAR `FOUND`, a clean stream `OK`, and after `kill -9` of clamd
the ping fails and the container stops (so the restart policy starts it again). A release with this change recreates both
scanners.

- **A release applies it.** When a release changes the `clamav` block of the databases compose file (or a top-level `x-`
  anchor) or anything under `infra/clamav-fileservice/`, `scripts/deploy-prod.sh` runs
  `up -d --no-deps --no-build --force-recreate clamav` first, alone, and waits for it to be healthy before anything else
  (file-service included) is recreated ([PRODUCTION_DEPLOYMENT §2.3a](../PRODUCTION_DEPLOYMENT.md)). No other service of
  that file is ever applied by a release. The deploy log says `file-service's scanner first`. Two releases that do NOT run
  it: the first one that ships this step (the deployer on disk is the old one) and a first deployment. Check after those,
  and apply by hand when needed.
- **By hand** (outside a release). An image bump or a changed compose block: `./scripts/claw.sh --prod db:up`
  (recreates only the containers whose configuration changed; the signatures stay on the `clamav-data` volume). An edit of
  `clamd.conf` alone changes no compose line, so `docker restart claw-clamav` is what loads it (the mount is a directory, so
  the restart sees the new file; the command copies it again at every start).
- **The release failed at the scanner** (`file-service's scanner (clamav) did not become healthy` or
  `docker compose up failed for file-service's scanner`). Nothing else was recreated and the SHA is not recorded, but the
  checkout is already on the new commit and uploads are refused while `clamav` is down. Read
  `docker logs claw-clamav`, then either fix forward and deploy again (the step runs again), or put the previous scanner
  back. In `/srv/clawai`: `CLAW_DEPLOY_TRIGGER=manual bash scripts/deploy-prod.sh <the recorded deployed SHA>` puts the
  checkout back and recreates `clamav` from it (the unfinished recreate is remembered in `.deploy/clamav-apply-pending`).
  A revert pushed as a new release does the same. If you repair the container by hand instead, delete that file.
- **`.deploy/clamav-apply-pending` blocks later deployments.** While it exists EVERY deployment, an unrelated hotfix
  included, recreates `clamav` first and stops there if it is not healthy. Emergency only, to ship something else past a
  scanner that cannot turn healthy: `CLAW_DEPLOY_SKIP_SCANNER=1 CLAW_DEPLOY_TRIGGER=manual bash scripts/deploy-prod.sh <sha>`
  on the server. It logs a `WARNING`, recreates no scanner (the Highlight one included), keeps the marker so the next normal
  deployment applies the change, and skips no file-service or application health check. Uploads stay refused while
  `clamav` is unhealthy.
- **What users see meanwhile.** A recreated clamd is healthy in about 20 s when the volume already holds signatures, and up
  to 60 to 90 s when it loads them cold. file-service retries for 90 s, so most scans only wait; after that they answer 503
  `ANTIVIRUS_UNAVAILABLE` (fail closed), and the next 30 s try once instead of waiting.
- **The container restarts in a loop right after an edit.** Read `docker logs claw-clamav`: `cp: cannot stat` means the
  directory mount is missing (the command exits on purpose rather than start clamd with the defaults); a clamd error naming a
  directive means a bad line in `clamd.conf` (a carriage return stops it: `.gitattributes` keeps the file LF).
- **Check the configuration took.** `docker exec claw-clamav clamconf | grep -E 'AlertExceedsMax|MaxFileSize|MaxScanSize|StreamMaxLength'`
  shows `yes` and `2147483647` (a later `MaxFileSize = 104857600` belongs to the milter, not clamd). To prove an over-limit
  stream is refused, never `OK`, run a temporary container with `MaxFileSize 1M` and `AlertExceedsMax yes`: a 3 MB stream
  answers `Heuristics.Limits.Exceeded.MaxFileSize FOUND`.
- **A refusal naming `Heuristics.Limits.Exceeded...` in the file-service log** is a file over a limit, or an archive that
  expands past 2 GiB. It is a refusal on purpose, not a scanner fault. (A Highlight upload above 2 GiB is not sent whole: the worker scans it in 1.5 GiB windows, ADR-272, and no single window should ever come back with this.)

## Also check

What exhausted memory. On 2026-09-25 the same deploy also started the
profile-gated scraper sidecars unintentionally (Firecrawl alone is multi-GB);
see ADR-121 and `scripts/deploy-prod.sh` profile handling.

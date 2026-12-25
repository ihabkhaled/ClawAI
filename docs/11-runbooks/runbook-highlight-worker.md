# Runbook: Highlight Studio worker (`highlight-worker`)

Highlight Studio turns a long recorded video into highlight clips. The heavy part (download, decode,
scan, render with ffmpeg) runs in its own production container so it can never starve Live
Intelligence's captions. It also parses hostile media, so it holds **no platform secret**. Decisions:
[ADR-237](../13-adr/adr-237-highlight-studio.md) (isolation) on
[ADR-221](../13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md)'s service, live-service.

## What runs where

| Container (production)  | Image               | `LIVE_ROLE`        | Migrates and seeds | Port                 | Volumes                                                                            |
| ----------------------- | ------------------- | ------------------ | ------------------ | -------------------- | ---------------------------------------------------------------------------------- |
| `claw-live-service`     | `claw-live-service` | `api`              | yes                | `127.0.0.1:4022`     | `highlight-clips-data` (serves the media route), `highlight-upload-data` (rw)      |
| `claw-highlight-worker` | `claw-live-service` | `highlight-worker` | never              | none, no nginx route | `highlight-work-data`, `highlight-clips-data`, `highlight-upload-data` (read-only) |

`highlight-upload-data` (ADR-254) holds the video files users upload as a job's source: the API writes and sweeps it
(abandoned after 1 hour, used once the job holds its own copy), the worker only reads it. It is created on the first
deploy that carries it (a new volume: recreate `live-service` and `highlight-worker`, no migration of data); a full
volume refuses new uploads with `HIGHLIGHT_DISK_UNAVAILABLE` and never touches a running job. `claw.sh reset:credentials`
removes it with the others.

A fifth container, `claw-highlight-clamav`, is the upload scanner (below); it is not this image.

Development runs ONE `claw-live-service` with `LIVE_ROLE=all` (everything, both volumes, migrates).
Unset means `api`: that is the service's own default (`app.config.ts`), so a container started without
the variable never runs the Highlight engine inside the API process. An unknown role refuses to start
with exit 64 (`apps/claw-live-service/docker-entrypoint.prod.sh`; the app's config refuses it too).

Mount points: `/var/lib/claw-highlights/work` (sources, audio, frames while a job runs) and
`/var/lib/claw-highlights/clips` (finished clips for 4 hours after their job ends, ADR-249). The image creates both
directories owned by `nestjs` (uid 1001), so a NEW named volume starts owned by the non-root user.

### The worker's box (`docker/docker-compose.prod.services.yml`)

| Setting                                | Value | Why                                                              |
| -------------------------------------- | ----- | ---------------------------------------------------------------- |
| `cpus`                                 | 2     | ffmpeg cannot take the host's 8 CPUs from captions and databases |
| `mem_limit` = `memswap_limit`          | 3g    | a runaway decode is killed, never swapped                        |
| `pids_limit`                           | 256   | a fork bomb in a hostile file stops at 256                       |
| `oom_score_adj`                        | 500   | under host memory pressure the kernel kills the worker first     |
| `cap_drop: [ALL]`, `no-new-privileges` | on    | a compromised ffmpeg gets no capability and cannot escalate      |
| `init`                                 | true  | reaps ffmpeg and yt-dlp children, forwards SIGTERM               |
| `stop_grace_period`                    | 30s   | time to checkpoint before SIGKILL                                |
| ports                                  | none  | no HTTP server at all: the worker listens on nothing             |

Proven 2026-11-29 on the built image under exactly these limits: capabilities 0, `NoNewPrivs 1`,
`pids.max 256`, `memory.max 3 GiB`, `memory.swap.max 0`, `oom_score_adj 500`, new volumes owned by
uid 1001 and writable.

## What the worker holds, and what it does not (ADR-237)

No `env_file`. Compose lists every variable, and `tools/__tests__/deploy-prod-highlight-worker.test.mjs`
pins the list:

| Variable                  | Value                                                                    |
| ------------------------- | ------------------------------------------------------------------------ |
| `NODE_ENV`, `LIVE_ROLE`   | `production`, `highlight-worker`                                         |
| `LIVE_DATABASE_URL`       | `postgresql://claw_highlight_worker@pg-live:5432/claw_live`, no password |
| `LIVE_SERVICE_URL`        | `https://live-service:4022` (the gateway)                                |
| `HIGHLIGHT_WORKER_TOKEN`  | the only secret                                                          |
| `NODE_EXTRA_CA_CERTS`     | `/certs/rootCA.pem`, the only certificate file mounted                   |
| `LIVE_ALLOW_HTTP_SOURCES` | `false`                                                                  |

Not there: `INTER_SERVICE_AUTH_TOKEN`, `JWT_SECRET`, `ENCRYPTION_KEY`, any provider key, `REDIS_URL`,
`RABBITMQ_URL`, any other database credential, the TLS private key (`claw.key`). The service refuses to
boot when one of the names in `HIGHLIGHT_WORKER_FORBIDDEN_ENV` is set (it prints the name, never the value),
or when `LIVE_DATABASE_URL` names another role or carries a password. So restoring `env_file` stops the
worker instead of handing it the secrets.

### The gateway

Everything that needs a key or moves money is done by `live-service` for the worker, under
`/api/v1/internal/highlight-worker/` (nginx never routes `/api/v1/internal/`). Auth is
`Authorization: HighlightWorker <HIGHLIGHT_WORKER_TOKEN>`, compared in constant time; the inter-service
token does not open it, and it opens no other route. It does: open, commit and abort of a fixed charge;
platform model calls; the user's picked models through chat; web search; speech-to-text; job stream frames.
Each paid call names the job and the lease. live-service reads the job from its own database and requires:
it exists, is not tombstoned, is `RUNNING`, the generation and owner match, the lease is live, and nobody
asked it to stop. The user, models, prices, surface, system prompts and policy come from that side.

| Gateway answer | Meaning                                                                      |
| -------------- | ---------------------------------------------------------------------------- |
| 401            | wrong or missing token, or live-service has none                             |
| 409            | the job is not running under that lease (`HIGHLIGHT_GATEWAY_LEASE_LOST`)     |
| 422            | outside the job's scope: wrong key, unit, pick, size or rendition            |
| 413            | over the route's body ceiling (8 KB; events 32 KB; speech 3 MB; models 6 MB) |

### The database role

`live-service` (`LIVE_ROLE=api`) writes the role `claw_highlight_worker` at every boot, after migrations and
before it listens. Log line: `the highlight worker database role is written`. Its password is derived from
`HIGHLIGHT_WORKER_TOKEN` with HKDF-SHA256 (the token is 256 random bits) and stored as a SCRAM verifier. It has no superuser, no role membership, nothing on
the `live_*` tables, the money tables (charges, spend reservations, model calls), rights or YouTube tables.
On `highlight_jobs` it may update only lease, progress, state and artifact columns, never the owner, picks,
price, policy version or approved maximum, and it cannot insert a job. Triggers stop it from restarting an
ended or paused job, undoing a cancel, deleting a job nobody asked to delete, or rewinding a lease. A new
table is denied until it is added to `highlight-worker-grants.constants.ts`; prove a change with
`gateway/__tests__/highlight-worker-db-role.pg.spec.ts` against a throwaway Postgres.

**Before this change the worker held the `claw` owner URL, and `claw` is a Postgres superuser on pg-live.**

## Network boundary (2026-11-30)

A compromised decoder opens its own sockets, so the boundary is Docker's routing, not the application. The
worker is on **three internal networks and nothing else**. All of it is in
`docker/docker-compose.prod.services.yml`; no host firewall rule is needed for it.

```text
                claw-highlight-link (internal)                 claw-network (shared)
  highlight-worker ──┬── live-service:4022 ───────────────────── nginx, auth, chat, ... databases
                     └── highlight-db-relay:5432 ─────────────── pg-live:5432 only
  highlight-worker ──── highlight-egress:3128 ── claw-highlight-uplink ── public internet (80, 443)
                claw-highlight-egress (internal)
  highlight-worker ──── highlight-clamav:3310 ───── claw-highlight-scan-uplink ── signature servers (freshclam only)
                claw-highlight-scan (internal)
```

| Network                      | Settings                       | Members (pinned by the test)                             |
| ---------------------------- | ------------------------------ | -------------------------------------------------------- |
| `claw-highlight-link`        | internal, no host address      | `highlight-worker`, `live-service`, `highlight-db-relay` |
| `claw-highlight-egress`      | internal, no host address      | `highlight-worker`, `highlight-egress`                   |
| `claw-highlight-uplink`      | ordinary bridge (has internet) | `highlight-egress`                                       |
| `claw-highlight-scan`        | internal, no host address      | `highlight-worker`, `highlight-clamav`                   |
| `claw-highlight-scan-uplink` | ordinary bridge (has internet) | `highlight-clamav`                                       |

- **`internal: true`** gives no route out: no internet, no cloud metadata (`169.254.169.254`), no other Docker
  network, and no lookup of external names.
- **`gateway_mode_ipv4: isolated`** (Docker 28 and later) and **`inhibit_ipv4: 'true'`** (older engines) give
  the bridge no host address. `internal: true` alone is not enough: measured 2026-11-30, a plain internal
  network still reached a service the host binds on `0.0.0.0` through the bridge gateway. The containers get no
  IPv6 address.
- **`highlight-db-relay`** copies bytes to `pg-live:5432`, a constant in
  `highlight-db-relay.constants.ts`. It exists so that pg-live keeps its networks: **no database container is
  recreated**. It reads and holds nothing; Postgres still authenticates every connection (SCRAM). At most 32
  connections, so a taken-over worker cannot use all of pg-live's slots.
- **`highlight-egress`** is the same guard class the worker already used on loopback
  (`sources/adapters/egress-proxy.adapter.ts`), now in its own container: it resolves every name itself,
  refuses the request when any answer is private, loopback, link-local, reserved or on its own networks, dials
  only a checked address, and allows ports 80 and 443. The worker's per-run loopback proxy chains to it
  (`HIGHLIGHT_EGRESS_URL`), still counts and caps the bytes, and has no direct fallback. The one direct request
  of the worker (the Facebook share-link redirect in PREFLIGHT) goes through it too. **A new outbound call from
  a worker provider must go through `EGRESS_UPSTREAM`; a plain `fetch` has no route and fails.**
- Both sidecars: no `env_file`, no variable, no volume, no published port, read-only root, no capability,
  `no-new-privileges`, memory and process limits.
- **Redis and RabbitMQ are not reachable and not needed**: the worker uses neither.

`tools/__tests__/highlight-worker-network.test.mjs` reads every compose file and fails when the worker gets
another network, when anything else joins one of these five, or when the two options or a sidecar's hardening
go missing. **The proof with real containers** is `node scripts/qa/highlight-worker-network-proof.mjs` (a
throwaway compose project derived from the production files; its header says how to compile first). Run it after
any change to these networks, the two sidecars or the egress guard.

Development has no separate worker (one `claw-live-service` with `LIVE_ROLE=all`), so **development is not
isolated**; its upload scanner is the optional compose profile `highlight-scan` on the shared network. Do not process untrusted sources on a development stack that holds real secrets.

## Upload scanner (ADR-259, 2026-12-03)

An uploaded video file is checked **in this worker**, not in the API container: magic bytes, then ClamAV, then ffprobe.
Decision and numbers: [ADR-259](../13-adr/adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md).

| Item      | Value                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Container | `claw-highlight-clamav`, service `highlight-clamav`, in `docker/docker-compose.prod.services.yml` (dev: profile `highlight-scan`)       |
| Image     | `clamav/clamav-debian:1.5.5@sha256:cae7b04f62d66416f2355847b4b300df1d6c18244a15cc6ec1733665eafac9a4` (version and digest move together) |
| Runs as   | uid 1000, read-only root, `cap_drop: ALL`, `no-new-privileges`, 2 CPUs, 3 GiB no swap, 128 processes, no port, no `.env`                |
| Config    | `infra/clamav/{clamd.conf,freshclam.conf,entrypoint.sh}` mounted as a directory; LF only (`.gitattributes`)                             |
| Volume    | `highlight-clamav-data` at `/var/lib/clamav`: signatures and the `scratch` folder (emptied at each start)                               |
| Networks  | `claw-highlight-scan` (internal; the worker is the other member) and `claw-highlight-scan-uplink` (its own freshclam route)             |
| Health    | the image's `clamdcheck.sh` (PING, PONG on 3310), every 30 s, start period 180 s                                                        |
| Updates   | `freshclam --daemon`, started once clamd answers; 12 checks a day, clamd notified (`SelfCheck 600` backstop)                            |
| Memory    | about 1 GiB resident after start (measured 962 MiB); limit 3 GiB                                                                        |

What the user sees: the upload shows "Checking the file for safety" while the row is `VALIDATING`. A clean file becomes
READY. An infected file is refused (`HIGHLIGHT_UPLOAD_INFECTED`, "blocked because it did not pass the safety scan"), the file
is deleted by the API and the signature is never shown or logged. **A scanner that cannot answer never lets a file through:**
the check is retried 15 s, 45 s and 120 s later (4 tries, within 40 minutes plus 20 per extra window), then refused with
`HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE` ("we could not scan the file right now"). The largest upload is
`min(maxUploadBytes ?? 4 GiB, maxSourceBytes, 20 GiB)`: a file above ClamAV's 2,147,483,645-byte stream limit is scanned in
overlapping 1.5 GiB windows (ADR-272), and any window that is not clean refuses the file.

**Timing (ADR-272 amendment, 2026-12-05).** clamd says nothing while it scans (about 14 MiB/s on a developer host). The
60 s idle timeout applies only while bytes are sent; the verdict is then waited for `2 min + size / 2 MiB/s` (14.8 min
for a window). `MaxScanTime` in `clamd.conf` (25 min) must stay above that wait: a scan clamd cuts is a refusal of the
file (`HIGHLIGHT_SOURCE_SCAN_LIMIT`), not a retry. Changing `clamd.conf` needs the scanner recreated (the deployer does
it when `infra/clamav` is in the release). **Deploy the new `clamd.conf` with the new worker**: the new worker waits
longer than the old 10 min `MaxScanTime`.

The worker logs one line when a check ends, with the upload id only (no file name, no signature):
`upload check <id>: passed` or `upload check <id>: refused (<HIGHLIGHT_ code>)`. A retry logs nothing there.

The digest was repinned on 2026-12-24 (upstream rebuilt `1.5.5`); see
[runbook-clamav-unreachable](runbook-clamav-unreachable.md) for what was proven before the repin.

### Deploy order for the scanner

The whole release is ordered by the deployer and listed step by step in "Rollout of the every-byte-scanned release" below
(preconditions, order, the three migrations with their locks, the post-deploy checks). The scanner's own steps:

1. **Migrations** (live-service runs them at boot, additive; three of them in this release, not one):
   `20261203100000_highlight_upload_check` (it also refuses an upload an older image left checked or checking with no job,
   whose owner starts again), `20261203110000_highlight_auto_upload_note` and
   `20261203130000_highlight_jobs_admin_list_index`. What each locks and how long it takes: the table in the rollout section.
2. **The scanner, healthy, before `live-service` and the worker are recreated: the deployer does it, nothing by hand.**
   `ensure_highlight_scanner` in `scripts/deploy-prod.sh` runs after the build and before the first application container
   is recreated (`compose up --no-deps` never waits for a `depends_on`, and image-only services used to be created last, so
   the first release would have started the worker with no scanner). It force-recreates the scanner when `infra/clamav` or
   the compose file is in the release (the first release that declares it is exactly that), and only makes sure it exists
   and runs (`--no-recreate`) when just the worker's code moved. Then it waits for it to be healthy with the deployer's own
   bounded wait (`CLAW_DEPLOY_HEALTH_TIMEOUT`, default 420 s; a crash loop fails after 3 restarts). **A scanner that does
   not come up fails the deployment right there**: `the upload scanner (highlight-clamav) did not become healthy`, with its
   last 200 log lines, no application container recreated, the recorded SHA unchanged. A release that changes only
   `infra/clamav` recreates the scanner once and touches nothing else. Rehearsed in `tools/__tests__/deploy-prod-e2e.sh`
   (scanner-only, worker-only, broad and unhealthy-scanner releases). Check the host first (`free -h`; "Host budget" below).

   **A failed scanner recreate blocks later deployments.** The deployer writes `.deploy/highlight-clamav-apply-pending`
   before it force-recreates the scanner and removes it once healthy. While the file exists EVERY deployment, an unrelated
   hotfix included, recreates the scanner first and stops there if it is not healthy; a revert or a redeploy of the recorded
   SHA recreates it too. Fix the scanner and deploy. **Emergency only**, to ship something else past a scanner that cannot
   turn healthy, on the server in `/srv/clawai`:
   `CLAW_DEPLOY_SKIP_SCANNER=1 CLAW_DEPLOY_TRIGGER=manual bash scripts/deploy-prod.sh <sha>`. It logs a `WARNING`, leaves
   both scanners alone (`clamav` too), keeps the marker so the next normal deployment applies the change, and skips no
   file-service or application health check. Uploads stay refused while the scanner is unhealthy. If you repair the
   container by hand instead, delete the marker.

   To bring it up by hand (a deployer that cannot run, or a stopped scanner), on the server in `/srv/clawai` with the
   release commit's compose file:

   ```bash
   docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml -f docker/docker-compose.prod.services.yml \
     up -d --no-deps --no-build highlight-clamav
   for i in $(seq 1 42); do [ "$(docker inspect --format '{{.State.Health.Status}}' claw-highlight-clamav)" = healthy ] && break; sleep 10; done
   docker inspect --format '{{.State.Health.Status}}' claw-highlight-clamav     # healthy, or read its logs
   docker stats --no-stream claw-highlight-clamav     # about 1 GiB; the host needs it besides the worker's 3 GiB
   ```

   The image ships signatures, so it is healthy in about a minute (the start period is 180 s); freshclam then updates them.

3. Then file-service alone (`ensure_file_service_first`, healthy before any caller of its scan route is recreated), then the
   rest of the release: the application containers (live-service, the worker, plugin-service, workspace-service) and nginx. `infra/nginx/locations.conf`
   changed (the upload chunk cap went from 5m to 4m, exactly one chunk) and the deployer reloads it itself
   (`reload_nginx`). A later release that touches `infra/clamav` or the compose file recreates the scanner first; for a
   minute or two its signatures load, uploads wait and retry, nothing is accepted unscanned.
4. Verify (names and outputs only):

   ```bash
   docker inspect --format '{{.Name}} {{.State.Health.Status}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} ports={{json .HostConfig.PortBindings}}' claw-highlight-clamav
   docker inspect --format '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' claw-highlight-clamav   # claw-highlight-scan claw-highlight-scan-uplink
   docker inspect --format '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' claw-highlight-worker  # claw-highlight-egress claw-highlight-link claw-highlight-scan
   docker logs --tail 20 claw-highlight-clamav | grep -E 'database|Self checking'      # signatures loaded and updating
   docker exec claw-highlight-clamav find /var/lib/clamav -maxdepth 1 -name 'daily.c*' -mtime -1 -print   # a file: updated within a day
   docker exec claw-highlight-worker node -e "const s=require('node:net').connect(3310,'highlight-clamav',()=>s.write('zPING\\0'));s.on('data',d=>{console.log(String(d));s.end()});s.on('error',e=>console.log(e.code))"   # PONG
   ```

### Rollout of the every-byte-scanned release (ordered checklist)

The release that ships the scanner also makes **every byte a user hands the platform go through a virus scan**: the
Highlight upload and link download (this worker plus `highlight-clamav`), Live Intelligence chunks, segments and recordings
(`live-service`), plugin imports (`plugin-service`) and Drive, OneDrive and SharePoint uploads (`workspace-service`), the
last three through file-service's `POST /api/v1/internal/files/scan`, and file-service itself, which now refuses to boot in
production with `CLAMAV_ENABLED=false` (ADR-262, ADR-264). Because the compose file changes (a broad-impact path) **every
image is rebuilt**. **Never push to `main` without the owner's explicit "deploy": a push to `main` is a production deploy.**

**Preconditions (hold the deploy if any one fails; all read-only):**

| Check                                     | Command                                                                                | Needs                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Available memory at least 3 GiB, low load | `free -m` (column `available`), `uptime`                                               | `available` of 3,072 MB or more, load average under 8 (the CPU count), no build running |
| Disk                                      | `df -h /`                                                                              | under 80% used (27% measured 2026-12-03); an image build and its cache need room        |
| Nothing unhealthy                         | `docker ps --filter health=unhealthy --format '{{.Names}}'`                            | empty output                                                                            |
| No deploy running                         | `pgrep -fa deploy-prod.sh`; `ls /srv/clawai/.deploy/`                                  | no process; no held `deploy.lock*`; `status.json` state not `running`                   |
| CI green on the exact commit              | `gh run list --commit <sha>`                                                           | every required run `success` on the commit that will be deployed                        |
| Scanning is on in file-service            | the deployer's preflight (manifest rule `file-service\|CLAMAV_ENABLED\|literal\|true`) | `.env` carries `CLAMAV_ENABLED=true`; any other value stops the release before a build  |

**Order (the deployer does all of it, in this order; nothing is typed by hand):**

1. **Preflight**: the required production `.env` values (names only, never values), the database containers, the TLS
   names. Nothing is built or recreated until it passes.
2. **Build every image, one at a time** (`COMPOSE_PARALLEL_LIMIT` defaults to 1). A failed build leaves production running
   the previous commit.
3. **`highlight-clamav`**: force-recreated and healthy (`ensure_highlight_scanner`).
4. **`file-service` alone**, healthy (`ensure_file_service_first`). It is recreated by itself because live-service,
   plugin-service and workspace-service call its scan route and answer 503 while it is missing or refused. A file-service
   that does not turn healthy fails the deployment here (`file-service did not become healthy`, last 200 log lines,
   `No caller was recreated`): none of the callers was touched, the SHA is not recorded, the status is `failed`.
5. **`chat-service` rolling**, one replica at a time.
6. **The remaining single-replica services together**: `live-service` (migrates the three migrations below, then writes the
   worker database role and the upload trigger), `highlight-worker` (waits for the role and the trigger), `plugin-service`,
   `workspace-service`, `memory-service`, `frontend`.
7. **The other image-only containers**, then **nginx**: `nginx -t`, then reload (the 4m upload chunk cap and the
   `/api/contact` location arrive here).
8. **Health wait** on every service of the plan, a **signature-age warning** if the scanner's database is older than two days,
   then the SHA is recorded.

The same order is rehearsed in `tools/__tests__/deploy-prod-e2e.sh` (stub docker, the real production compose): scanner
first, file-service alone before live-service, an unhealthy file-service stopping the release, file-service absent from the
plan changing nothing.

**Migrations (live-service, applied in order at live-service boot).** Prisma applies them when the new container starts,
**after the old container has stopped** (compose recreates it), so the Highlight API and the Live API are down for the
recreate plus the migration plus the boot, normally under a minute. `highlight-worker` is recreated in the same step and
waits for the database role and the trigger that live-service writes at boot, so it turns healthy only after them.
Measured on production on 2026-12-03 (read-only): `highlight_jobs` 5 rows (208 kB), `highlight_uploads` 0 rows.

| Migration                                        | What it does                                                                                                                                                                  | Lock                                                                                                                                      | Expected time on production                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `20261203100000_highlight_upload_check`          | ten columns on `highlight_uploads` (nullable or constant default, no rewrite), then one `UPDATE` that refuses old unscanned `READY` and `VALIDATING` uploads that have no job | `ACCESS EXCLUSIVE` on `highlight_uploads` from the `ALTER` until the transaction ends, so through the `UPDATE`; it reads `highlight_jobs` | milliseconds (0 rows to update); scales with the row count of `highlight_uploads` |
| `20261203110000_highlight_auto_upload_note`      | one nullable column on `highlight_jobs`, no default, no backfill                                                                                                              | `ACCESS EXCLUSIVE` on `highlight_jobs` for the instant of the `ALTER`                                                                     | milliseconds                                                                      |
| `20261203130000_highlight_jobs_admin_list_index` | `CREATE INDEX` (not `CONCURRENTLY`) on `highlight_jobs (created_at DESC, id DESC)`                                                                                            | `SHARE` on `highlight_jobs`: writes wait while it builds, reads continue                                                                  | milliseconds (5 rows); the lock is held for the build only                        |

(`20261203120000` is not used.) If a migration fails, live-service does not start, `compose up` fails or the health wait
fails, and the deployment ends `failed` with the SHA unrecorded; read `docker logs claw-live-service`, never reverse a
migration by hand (they are additive).

**Post-deploy verification (names and outputs only; all read-only except the one admin upload):**

```bash
docker ps --filter health=unhealthy --format '{{.Names}}'                                    # nothing
docker inspect --format '{{.State.Health.Status}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' claw-highlight-clamav   # healthy oom=false restarts=0
docker inspect --format '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' claw-highlight-clamav   # claw-highlight-scan claw-highlight-scan-uplink
docker inspect --format '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' claw-highlight-worker   # claw-highlight-egress claw-highlight-link claw-highlight-scan
docker exec claw-highlight-worker node -e "const s=require('node:net').connect(3310,'highlight-clamav',()=>s.write('zPING\\0'));s.on('data',d=>{console.log(String(d));s.end()});s.on('error',e=>console.log(e.code))"   # PONG
docker exec claw-highlight-clamav find /var/lib/clamav -maxdepth 1 -name 'daily.c*' -mtime -1 -print   # a file: signatures updated within a day
free -m                                                                                      # after the first freshclam update; compare with before
docker logs claw-live-service 2>&1 | grep -c 'highlight worker database role is written'     # 1 per live-service start
echo "select count(*) from _prisma_migrations where migration_name like '202612031%' and finished_at is not null" | docker exec -i claw-pg-live sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'   # 3
docker exec claw-nginx nginx -t                                                              # syntax is ok
docker exec claw-nginx nginx -T 2>/dev/null | grep -c 'client_max_body_size 4m'   # at least 1: the upload chunk cap
docker exec claw-nginx nginx -T 2>/dev/null | grep -c 'location = /api/contact'   # 1
```

Then, once, as an administrator in the browser (one real action; not a probe script): upload one small clean MP4 in the
Highlight wizard and watch it go `VALIDATING` then `READY`. **Never put the EICAR test file on production**: its detection is
proven by `scripts/qa/highlight-worker-network-proof.mjs` on a developer machine, and a real user's upload of it is refused
the same way. After 15 minutes with real traffic, check again:

```bash
docker logs --since 15m claw-live-service 2>&1 | grep -ciE 'SCAN_UNAVAILABLE|files/scan.*404'     # 0
docker logs --since 15m claw-plugin-service 2>&1 | grep -ciE 'SCAN_UNAVAILABLE|files/scan.*404'   # 0
docker logs --since 15m claw-workspace-service 2>&1 | grep -ciE 'SCAN_UNAVAILABLE|files/scan.*404' # 0
docker logs --since 15m claw-highlight-worker 2>&1 | grep -c 'no verdict'                         # 0 once signatures are loaded
free -m; df -h /; docker ps --filter health=unhealthy --format '{{.Names}}'                       # memory, disk, nothing unhealthy
docker inspect --format '{{.Name}} restarts={{.RestartCount}}' claw-highlight-clamav claw-file-service claw-live-service claw-highlight-worker   # all 0
```

A non-zero count in the first three, or a scanner with `restarts` above 0 or `oom=true`, is the "Scanner symptoms" table
below, not something to leave for later.

### Rollback of the every-byte-scanned release

There is **deliberately no lever to turn the scan off**: no flag, no `.env` value (file-service refuses `CLAMAV_ENABLED=false`
at boot in production), no policy field, no skip header. The only way back is the code.

1. **Revert and redeploy.** Revert the release commit(s) on `main` and deploy (the owner's "deploy" again). Every image is
   rebuilt, because the compose change that is reverted is broad-impact. The deployer never removes a service that left the
   compose file: remove the scanner deliberately when you are sure (`docker rm -f claw-highlight-clamav`); never remove the
   volume `highlight-clamav-data` as a way to refresh signatures.
2. **The schema is additive and stays.** The ten `check_*` columns and `scanned_at`, `auto_upload_note` and the
   `highlight_jobs_created_at_id_idx` index are harmless to older code, and the worker role, the `highlight_worker_upload_guard`
   trigger and the grants are harmless after a revert (older code never reads them). **Never reverse a migration by hand.**
3. **The one step that cannot be undone:** `20261203100000`'s `UPDATE` turned every old unscanned `READY` or `VALIDATING`
   upload that had **no job** into `REJECTED` with `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`. A revert does not bring those rows
   back; their owners upload the file again (uploads that already had a job were not touched). On 2026-12-03 production held
   0 rows in `highlight_uploads`, so nobody is expected to be affected by the first release.
4. **A failed deploy puts the previous images back by itself**
   ([PRODUCTION_DEPLOYMENT §2.5a](../PRODUCTION_DEPLOYMENT.md#25a-a-failed-deployment-rolls-back)): `:latest` and the
   replaced containers go back to the previous release, the migrations stay, and `highlight-clamav`, `clamav` and the nginx
   configuration are not covered. Read the `Rollback summary` at the end of the deploy log. If there is none (the deploy was
   killed with `SIGKILL`, or the host rebooted in the middle), do not "just restart" a service and assume it is the old
   version (`docker inspect --format '{{.Image}}' <container>` against `docker images`).
5. While the scanner or file-service is down the platform **refuses** uploads (503 or "we could not scan the file right now");
   it never accepts a file unscanned. That is the intended failure, not a rollback trigger on its own.

### Signatures survive a recreate

The signatures and the scan scratch folder are on the named volume `highlight-clamav-data` (`/var/lib/clamav`). A deploy
recreates the container, never the volume (`deploy-prod.sh` runs no `docker volume rm`, no `down`; a test fails on either),
so a restart reloads the signatures from disk in 60 to 90 s and downloads nothing: the entry point runs a foreground
`freshclam` only when the volume holds no database (it never does: the image ships one and Docker seeds the new volume from
it), and the daemon's twelve checks a day are version lookups that download only a newer database, so a release or a crash
loop cannot reach the mirror's rate limit. Raising the image version keeps the volume (freshclam brings it up to date);
never remove the volume to "refresh" signatures. The health check's start period (180 s) is double the measured load, and
start period + 5 retries + timeout (340 s) fits inside the deployer's 420 s wait (`highlight-clamav-config.test.mjs`).

### Host budget (production memory and CPU)

**Measured on the production host on 2026-12-03 (read-only):**

| Item                      | Value                                                                                                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory                    | 15,986 MB total, about 7.4 GB available (one later reading: 6.5 GB available), swap 5.3 of 8.2 GB used                                                                                                                     |
| CPU                       | 8                                                                                                                                                                                                                          |
| Containers                | 58, all healthy                                                                                                                                                                                                            |
| Existing clamd            | file-service's own `clamav`: about 1.0 GiB resident, a 16 s signature reload                                                                                                                                               |
| The new scanner           | about 1 GiB resident in steady state (962 MiB measured right after start), up to about 2 GiB while it reloads (an estimate, not measured: `ConcurrentDatabaseReload yes` keeps the old engine until the new one is loaded) |
| Caps added by this change | the scanner 3 GiB (no swap) and 2 CPUs, the worker 3 GiB and 2 CPUs                                                                                                                                                        |

The production compose declares hard caps only for `file-service` (6 GiB), the worker (3), the scanner (3) and the two worker
sidecars (0.44): **12.44 GiB of caps, and every other container (about 40, the databases and file-service's own `clamav`
included) has none.** On a 16 GB host with the stack running, the scanner is a second clamd beside file-service's, and 4 of
the 8 CPUs can be claimed by the worker and the scanner together: it is an overcommit of the caps, not of the typical use. The
host already uses about 5 GB of swap, so memory pressure is real: a build on this host takes memory and CPU too
([runbook-server-overloaded-by-builds](runbook-server-overloaded-by-builds.md); clamd was OOM-killed once there under build
pressure). The worker's `oom_score_adj` of 500 makes the kernel kill the worker before the scanner.

**Precondition: hold the deploy, do not start it, if `free -m` shows less than 3 GiB (3,072 MB) in the `available` column**, or
the load is high, or a build is running. Free memory or wait; lower the scanner's `mem_limit` only after measuring its reload
peak (watch `docker stats --no-stream claw-highlight-clamav` across a freshclam update). After the first freshclam update of
the new scanner, read `free -m` again and record it in the QA record of the release.

### Prove the scanner (after a change of the image or of `infra/clamav`)

`node scripts/qa/highlight-worker-network-proof.mjs` builds a throwaway project with the REAL pinned image and
configuration, shows the worker reaches `highlight-clamav:3310` and nothing else, no other container reaches it, it has its own
route for freshclam, and that the worker's own client scans a clean file (CLEAN) and the EICAR test file (INFECTED). For
the real client alone against a scanner started the way production starts it:

```bash
docker run -d --name hl-clam --user 1000:1000 --read-only --tmpfs /tmp:rw,size=64m,uid=1000,gid=1000 --cap-drop ALL \
  -v hl-clam-data:/var/lib/clamav -v "$PWD/infra/clamav:/etc/claw-clamav:ro" -p 127.0.0.1:33310:3310 \
  --entrypoint /bin/sh <the pinned image> /etc/claw-clamav/entrypoint.sh
HIGHLIGHT_CLAMD_SPEC_PORT=33310 npx vitest run src/modules/highlights/upload-check/__tests__/highlight-clamd-real.spec.ts
```

Never relax `AlertExceedsMax yes` or lower `StreamMaxLength`, `MaxFileSize` or `MaxScanSize`: ClamAV then answers "stream: OK"
for a file over a limit WITHOUT scanning it (measured). ClamAV detects the EICAR test file only when it is the whole file.

### Scanner symptoms

| Symptom                                        | Likely cause                                                                       | Action                                                                                                                            |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| every upload ends "we could not scan the file" | the scanner is down, unhealthy or still loading its signatures                     | `docker ps`, `docker logs claw-highlight-clamav`; `docker restart` it; wait for healthy                                           |
| the worker log says `no verdict (UNREACHABLE)` | the scanner is not on `claw-highlight-scan`, or is restarting                      | `docker inspect` its networks; compose recreates it with the right ones                                                           |
| `no verdict (PROTOCOL)`                        | clamd answered an error (a limit smaller than the file, a bad signature database)  | `docker logs claw-highlight-clamav`; compare `clamd.conf` limits with `HIGHLIGHT_CLAMD_MAX_STREAM_BYTES`                          |
| `no verdict (TIMEOUT)`                         | a very slow disk or CPU starvation, or a scanner below 2 MiB/s                     | `docker stats`; the verdict wait is 2 min + size / 2 MiB/s from the last byte, then it is retried                                 |
| the scanner restarts again and again           | killed for memory (`OOMKilled true`), or a config line it refuses (a CR in a file) | `docker inspect --format '{{.State.OOMKilled}}'`; the log names the option; keep the files LF                                     |
| signatures are old                             | freshclam cannot reach `database.clamav.net` (its uplink network, DNS, a firewall) | `docker logs claw-highlight-clamav \| grep -i fresh`; the uplink network has the internet route                                   |
| `daily.c*` older than a day                    | the same; the status page reads Degraded after 2 days                              | `docker exec claw-highlight-clamav find /var/lib/clamav -maxdepth 1 -name 'daily.c*' -mtime -1 -print`: prints nothing when stale |

### Scanner health on the status page (2026-12-03, ADR-259 amendment)

The scanner is still reachable only by the worker. Once a minute the worker asks clamd `zVERSION` and upserts **one row**,
`highlight_scanner_health` (migration `20261203140000_highlight_scanner_health`). `live-service`'s `/health` reads that row
and answers `services.highlightClamav`, `services.highlightClamavSignatures` and `scannerSignatureAgeSeconds`;
health-service lifts the two into rows of their own. No new network, port, route or secret.

The same row is the worker's heartbeat on the admin dashboard: `highlight-worker` reads DOWN when `checked_at` is older
than 5 minutes (or there is no row). Check `docker ps` and `docker logs claw-highlight-worker`, then the database relay.
A first deploy shows it DOWN until the worker's first write, about a minute after it starts.

One failed or slow probe changes nothing: the worker writes "unreachable" only after two in a row. A heartbeat is stale
when it is over 5 minutes old, or more than 1 minute ahead of live-service's clock.

| What happened                                                        | Status page, "Video upload scanner (ClamAV)" | `claw_service_up`                                     |
| -------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| clamd answers, signatures at most 2 days old                         | Operational                                  | `highlight-clamav` 1, `highlight-clamav-signatures` 1 |
| clamd answers, signatures older than 2 days or of unknown age        | **Degraded**                                 | `highlight-clamav` 1, `highlight-clamav-signatures` 0 |
| 2 probes in a row unanswered, or a stale heartbeat (production)      | **Down**                                     | both 0                                                |
| no row yet, live-service down, or an older live-service              | Unknown                                      | no series                                             |
| development without the `highlight-scan` profile, or the skip switch | Disabled                                     | no series                                             |

Check it, on the host:

```bash
docker exec -e NODE_EXTRA_CA_CERTS=/certs/rootCA.pem claw-live-service node -e "require('https').get('https://live-service:4022/api/v1/health',r=>r.pipe(process.stdout))"
docker logs claw-highlight-worker 2>&1 | grep 'upload scanner:' | tail -5     # one line per change: condition and age in hours
docker exec claw-pg-live psql -U claw -d claw_live -c 'select * from highlight_scanner_health'
```

- **Down but `docker ps` says the scanner is healthy:** the worker is not writing. Check `claw-highlight-worker` is up,
  then its log for `the scanner health row could not be written` (the role grant is written by live-service at boot:
  restart `live-service` before the worker).
- **Degraded right after a first start:** clamd reports the database it has **loaded**. A new volume starts with the image's
  own signatures until freshclam has downloaded and clamd has been told to reload (`NotifyClamd` in `freshclam.conf`;
  `SelfCheck 600` is the backstop). Still Degraded after that: `docker restart claw-highlight-clamav` loads the files on
  disk.
- **Deploy:** the migration and the grant are written by `live-service` at boot, before the worker starts. `health-service`
  may go before or after: an older live-service has no key, so the component reads Unknown.
- **Limit:** the row is the worker's word. A taken-over worker could write "healthy"; it is already the checker of every
  upload ("What a taken-over worker can still do"). The CHECK constraint keeps it to one row.

**Alerting (ADR-268).** There are no Prometheus alert rules; health-service mails `CONTACT_EMAIL_TO` itself when
`highlight-clamav` stays down for 10 minutes, or `highlight-clamav-signatures` stays down for 10 minutes while the
scanner is up, and again when it recovers. One mail per incident; see "Where it shows up" in
[runbook-clamav-unreachable](runbook-clamav-unreachable.md) for a missing mail (the Redis keys end in the row name).
Also visible: the status page, its incident list, the aggregate health (`degraded`) and the worker's WARN line. The
deployer warns after a release that carries the scanner or the worker (`warn_stale_scanner_signatures`; it never fails
a release).

### The private copy of an upload (attack review, 2026-12-03)

The check reads an upload once into `work/upload-check/<id>-g<generation>.bin` (mode 0400) on the worker's own volume, and
sniffs, scans and probes that copy, because the API container can rewrite the original. Operate it like this:

- **Disk:** one more copy of the file on the worker volume while a check runs (up to the largest upload, 4 GiB by default,
  20 GiB at most; one check at a time per replica), on top of the job budget. **Raising `maxUploadBytes` to S needs, per
  concurrent big job, about 2.4 x S of `diskBudgetBytes` and, per open upload, S more on the API volume; keep
  `minFreeDiskBytes` free (creating an upload above 2 GiB needs 2 x S + `minFreeDiskBytes` free).** A volume without room makes the check "no verdict": retried, then "we could not scan the file right now".
- **Leftovers:** the copy is removed when the check ends, whatever the outcome. After a crash, files of that folder older
  than 6 hours are removed when the worker starts and by its periodic look. Never delete a fresh one by hand while a check runs.
- **Trigger:** `highlight_worker_upload_guard` is rewritten by the API at boot (worker-role provisioning), not by a
  migration, so the API (new image) must start before the worker relies on it. A worker verdict now needs an unexpired lease on
  the row, a lowercase 64-hex sha256, a length within the row's queued limit, a picture size, and a scan time within 60 s of
  now; an error `42501` naming one of those is that rule firing.
- **The guard is a narrowing, not a seal:** the worker role is shared and is the checker. The trigger now allows a lease
  write only as a claim, renewal or release, a verdict only as a release, and one row per statement; a compromised worker can
  still claim an unleased queued row and finish it with a made-up hash inside the bounds. An error `42501` naming "claims
  only", "renews only", "releases only", "holds a lease on" or "one upload at a time" is that rule firing.
- **Recordings above 15,000,000 bytes** (Live Intelligence, API role) are streamed to file-service `POST /api/v1/internal/files/scan-stream`
  (up to 1,600,000,000 bytes, ClamAV in constant memory, 2 at a time per file-service process; live-service allows one in flight).
  A recording that keeps ending "no verdict" is file-service busy (`503 SCAN_BUSY`, `Retry-After: 15`) or its ClamAV down: it is
  sent again every 15 s and the run ends after 10 minutes of that. **Deploy order: file-service before live-service**
  (`deploy-prod.sh` `ensure_file_service_first` already does it); an older file-service has no such route and every recording
  would end as no verdict. file-service's class check follows Live's own sniff (TS, FLV, AC-3, MP4 and
  QuickTime with or without `ftyp`); one that is still refused with `magic_bytes` has an `ftyp` brand or a header
  file-service does not know (ADR-262 addendum).
- **Leftover copies:** a new claim removes the earlier claims' copies of the same upload; the loop purges copies older than
  6 hours every 10 minutes.
- **Shared upload space (ADR-259 decisions 20 to 23):** a Free account holds one largest file, and Free creates are
  refused (`HIGHLIGHT_DISK_UNAVAILABLE`) once all open uploads would pass half of `diskBudgetBytes` (policy
  `freeUploadSharePercent`, per account `freeMaxOpenUploadBytesPerUser`; both via `PUT /api/v1/highlights/admin/policy`).
  An upload still receiving after 24 hours is dropped. If Free users report "no space" while the volume has room, look at
  `highlight_uploads` in `UPLOADING`/`VALIDATING`/`READY` by user: about 25 busy Free accounts can fill the Free half;
  the control for that is sign-up abuse handling (rule 69).
- **"Too large" on a file under the cap:** ClamAV's own limits (`Heuristics.Limits.Exceeded.*`, for example MaxScanTime) end
  as `HIGHLIGHT_SOURCE_SCAN_LIMIT`, once, with no retry; if it happens on ordinary files, `infra/clamav/clamd.conf` limits
  are lower than the largest upload.

### Link downloads use the same scanner (Track L, 2026-12-03)

A video the worker downloads from a link is sniffed and scanned by this scanner too, between the download and ffprobe
(ADR-259 amendment, decision 11). Nothing new to deploy for it: the same `highlight-clamav`, the same network, the same
worker image. What changes for the operator:

- A job that shows "we could not scan the file right now" (`HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`) at ACQUIRE is the scanner
  being unavailable for about 26 minutes (8 tries; the downloaded file is kept between tries). Fix the scanner (the table
  above), then resume or recreate the job.
- `no verdict` lines in the worker log now also come from jobs, not only uploads. They carry a category and never a link.
- An infected download fails the job with `HIGHLIGHT_UPLOAD_INFECTED` and the file is deleted at once; the log line is
  `an uploaded file did not pass the safety scan (infected=true)` (the wording is the upload check's) and names nothing.
- A download is capped at 2,147,483,645 bytes (what ClamAV can scan): a very long 1080p video fails `HIGHLIGHT_SOURCE_SCAN_LIMIT`
  while downloading. Lowering `maxSourceHeight` in the Highlight policy makes downloads smaller.
- **Not this scanner:** browser tab audio, HLS segments and recordings of Live Intelligence run in the API role, which cannot
  reach `highlight-clamav`; they use file-service's `POST /api/v1/internal/files/scan`. If every Live chunk, segment or
  recording suddenly fails (503 `LIVE_CAPTURE_SCAN_UNAVAILABLE`, "poll failed ... LIVE_SCAN_UNAVAILABLE" in live-service's
  log), file-service or its `clamav` is down or too old to have that endpoint. file-service always deploys BEFORE live-service
  (the deployer enforces it: "Rollout of the every-byte-scanned release").

### What a taken-over worker can still do

- **Call any live-service route on port 4022**, without nginx in front: nginx's rate limits do not apply and
  client-address headers are its to choose. Every route still asks for its own credential (a user's token, a
  signed media or close token, the inter-service token, which it does not hold, or the worker token, which it
  does); only health is open.
- **Speak to pg-live through the relay.** It can use its restricted role (below) and can try passwords for any
  other role, the owner included, which is a superuser. The production password is unique and random
  (`scripts/rotate-db-passwords.sh`), and the Postgres pre-login code is exposed to it.
- **Send anything to any public address on ports 80 and 443**, this site's own public address included (as an
  internet client). Public egress is what downloading needs, so exfiltration of what it can read is possible.
  The proxy keeps no list of destinations.
- **Use a worker's own powers.** Treat the token as lost with it: ffmpeg and yt-dlp get a filtered environment,
  but they run as the same user as the worker process, so code execution in them can read its environment, and
  with it the token and the derived database password. It reads every highlight job's rows (source URLs, which
  can carry share tokens, transcripts, clip text) and both highlight volumes (every user's finished clips); it
  can corrupt, fail or stall jobs and write misleading progress frames; and for jobs that are queued or running
  it can have platform models, search and speech called (bounded per job, plus the daily budget) and charge the
  user up to the maximum that user approved, for work not done.
- **The platform's spend ceilings** (per-job counts, the daily model budget) are the bound on platform money.
  Search and speech-to-text have only the per-job count.
- **Not closed by this:** an escape from the container itself (shared kernel); live-service, which still runs
  `yt-dlp` for the source probe and Live's server pull with every secret of the API and the shared network; and
  every other service reads the shared `.env`, so each also holds `HIGHLIGHT_WORKER_TOKEN` (each already holds
  the stronger inter-service token).

### Optional host firewall (defense in depth, never required)

The worker needs none. `highlight-egress` and `highlight-db-relay` are on ordinary bridges, so **if one of them
were taken over**, it could reach what any container can: the cloud metadata address and host services bound on
all interfaces. To close that for the proxy too, on the host (it does not persist across a reboot or a
re-created network):

```bash
BR="br-$(docker network inspect claw-highlight-uplink --format '{{.Id}}' | cut -c1-12)"
sudo iptables -I DOCKER-USER -i "$BR" -d 169.254.0.0/16 -j DROP   # cloud metadata
sudo iptables -I INPUT -i "$BR" -j DROP                           # services on the host itself
```

## The heartbeat contract (the worker code must honour it)

The healthcheck is a file, because the worker has no port:

- **File:** `/var/lib/claw-highlights/work/.heartbeat`.
- **Writer:** the `highlight-worker` role process (the `all` role may write it too; nothing checks it in
  development).
- **Cadence:** every 10 s (`HIGHLIGHT_HEARTBEAT_MS`) once the engine starts, whatever it is doing: idle,
  the feature switched off (`featureEnabled: false`, the seeded default), the kill switch on, a job running.
  It proves the event loop is alive, not that a job progresses (job progress is the 60 s lease).
- **Not before:** the engine starts only after the database role can read the migrated tables AND the gateway
  accepted the token (asked every 3 s, at most 200 times, then the process exits). A missing role or a wrong
  token therefore leaves the container unhealthy and fails the deploy. The log says what it waits for.
- **How:** update the file's modification time (write a small JSON such as `{pid, at}` to a temporary file
  in the same directory and rename it over `.heartbeat`, or `utimes` an existing file). No secret, URL or
  job content in it.
- **Stop:** stop writing once shutdown begins, so a stopping worker is reported unhealthy.
- **Check:** `node -e` reads only the modification time; older than 60 s or missing is a failure.
  `interval 15s`, `timeout 5s`, `retries 4`, `start_period 120s`: a frozen worker is unhealthy within about
  two minutes, and the deploy's health wait fails instead of recording a broken rollout.

A running worker stays healthy while live-service is down: gateway calls fail and units are retried.

## Deploy

Run on the production server, in `/srv/clawai`, with the feature still off. **No database container is created,
recreated or restarted, no volume changes and no host firewall rule is needed.**

1. **Check the engine.** `docker version --format '{{.Server.Version}}'`. The boundary was proven on 29.7.2. 28
   or later uses `gateway_mode_ipv4`; an older engine relies on `inhibit_ipv4`, which is **not proven**: step 6
   shows whether it worked.
2. **Create the token on the server** before the release deploys. The checkout still holds the previous
   commit, so take the script and manifest from the release commit. The value is generated there
   (`openssl rand -hex 32`), appended to `.env` and never printed:

   ```bash
   cd /srv/clawai && git fetch origin main
   git show origin/main:scripts/ensure-prod-env.sh > /tmp/ensure-prod-env.sh
   git show origin/main:scripts/prod-required-env.manifest > /tmp/prod-required-env.manifest
   bash /tmp/ensure-prod-env.sh --env /srv/clawai/.env --manifest /tmp/prod-required-env.manifest \
     --services "live-service highlight-worker"
   rm /tmp/ensure-prod-env.sh /tmp/prod-required-env.manifest
   ```

   It also checks `ENCRYPTION_KEY` for live-service. Without this step the deploy's preflight refuses before
   it builds anything. Never type the value by hand, paste it anywhere or `cat` `.env`.

3. **Check the root certificate is a readable file** (a missing source would make Docker create a directory):
   `test -f certs/rootCA.pem && stat -c '%A' certs/rootCA.pem` (it must be readable by others, uid 1001).
4. Deploy auth, chat and file-service no later than live-service (their Highlight changes come first; the deployer recreates
   file-service alone and waits for it before live-service, plugin-service and workspace-service). The
   release edits the production compose file, a broad-impact path, so every image is rebuilt. The deployer
   builds `claw-live-service` ONCE and creates all four containers of the table above from it
   ([deployment-guide](../08-runtime-devops/deployment-guide.md), "One image, several containers"). Compose
   creates the three `claw-highlight-*` networks, and the recreate of `live-service` attaches it to the link
   network (the same short restart as any deploy; nginx keeps reaching it on `claw-network`). `pg-live` is not
   touched: its container, networks and `pg-live-data` volume stay as they are.
5. live-service migrates, writes the worker role, then listens. The worker waits for it and both sidecars and
   turns healthy.
6. **Verify the boundary** (needs the host; prints no value):

   ```bash
   docker inspect --format '{{.Name}} {{.State.Health.Status}}' claw-highlight-db-relay claw-highlight-egress
   docker inspect --format '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' claw-highlight-worker
   #   claw-highlight-egress claw-highlight-link      (never claw-network)
   for n in claw-highlight-link claw-highlight-egress; do
     BR="br-$(docker network inspect "$n" --format '{{.Id}}' | cut -c1-12)"
     echo "$n internal=$(docker network inspect "$n" --format '{{.Internal}}') host-ipv4=$(ip -4 -o addr show "$BR" | wc -l)"
   done                                               # both: internal=true host-ipv4=0
   docker exec claw-highlight-worker node -e "const n=require('node:net');for(const [h,p] of [['redis',6379],['pg-live',5432],['1.1.1.1',443],['169.254.169.254',80],['live-service',4022],['highlight-db-relay',5432],['highlight-egress',3128]]){const s=n.connect(p,h);s.setTimeout(4000,()=>{console.log(h,'blocked');s.destroy()});s.on('connect',()=>{console.log(h,'REACHABLE');s.destroy()});s.on('error',()=>console.log(h,'blocked'))}"
   #   blocked: redis, pg-live, 1.1.1.1, 169.254.169.254    REACHABLE: the last three
   ```

   If `host-ipv4` is 1, the engine ignored both options: keep the feature off, and until the engine is upgraded
   close it with `sudo iptables -I INPUT -i "$BR" -j DROP` for each of the two bridges.

7. **Verify the rest** (names only, never a value):

   ```bash
   docker inspect --format '{{.Image}}' claw-live-service claw-highlight-worker      # two equal ids
   docker logs claw-live-service 2>&1 | grep -c 'highlight worker database role is written'
   docker ps --filter name=claw-highlight-worker --format '{{.Status}}'               # healthy
   docker exec claw-highlight-worker sh -c 'env | cut -d= -f1 | sort'                 # no shared secret name
   docker exec claw-highlight-worker ls /certs                                        # rootCA.pem only
   echo "select rolsuper, rolcreaterole, rolcreatedb from pg_roles where rolname = 'claw_highlight_worker'" |
     docker exec -i claw-pg-live sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'   # one row: f|f|f
   curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<domain>/api/v1/internal/highlight-worker/ping     # 404
   ```

8. nginx: the Highlight Studio routes are in `infra/nginx/locations.conf` and the log format in
   `nginx.conf`, both bind-mounted single files. The deployer applies them itself (`reload_nginx`: it
   recreates nginx when the running container still sees an old file, runs `nginx -t`, then reloads;
   [runbook-nginx-stale-config](runbook-nginx-stale-config.md)). Check afterwards that
   `curl -s -o /dev/null -w '%{http_code}' https://<domain>/api/v1/highlights/config` is not an HTML page.
9. Leave the feature off (`featureEnabled: false`) until an admin enables it after live verification, one real
   download from each platform you will allow included (the worker now reaches them through the proxy only).

### Rotate the token

Remove the `HIGHLIGHT_WORKER_TOKEN=` line from `.env`, run `bash scripts/ensure-prod-env.sh --env
/srv/clawai/.env --services highlight-worker`, then **recreate** (a restart keeps the old environment)
live-service first, then the worker:
`docker compose --env-file .env -p claw -f docker/docker-compose.prod.services.yml up -d --no-deps --no-build --force-recreate live-service`,
wait until healthy, then the same for `highlight-worker`. The role's password changes with it. If you suspect
the worker was taken over: kill switch first, stop the worker, rotate, then read its jobs and charges.

## Diagnose

```bash
docker ps --filter name=claw-highlight-worker --format '{{.Names}} {{.Status}}'
docker inspect --format '{{json .State.Health}}' claw-highlight-worker   # last check outputs
docker exec claw-highlight-worker stat -c '%y' /var/lib/claw-highlights/work/.heartbeat
docker stats --no-stream claw-highlight-worker claw-live-service          # CPU and memory against the caps
docker inspect --format '{{.State.OOMKilled}} restarts={{.RestartCount}}' claw-highlight-worker
docker system df -v | grep highlight                                      # volume sizes
docker logs --tail 200 claw-highlight-worker
```

| Symptom                                   | Likely cause                                                                                                                       | Action                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| unhealthy, no `.heartbeat`                | still waiting, or it crashed at boot                                                                                               | `docker logs`: it names what it waits for, or the refused variable                                                                 |
| waiting for the database role and tables  | live-service wrote no role (no token, or old image), or the two containers read DIFFERENT tokens (the password is derived from it) | `docker logs claw-live-service` (role line); recreate both after setting the token                                                 |
| waiting for the gateway to accept it      | live-service is down or older than the token, or TLS fails                                                                         | recreate live-service; check `certs/rootCA.pem` signed its certificate                                                             |
| every download fails, worker healthy      | `highlight-egress` is down, or the host's DNS or outbound 80/443 fails for it                                                      | `docker ps`, `docker logs claw-highlight-egress` (it logs counts of refused inside targets, never a destination)                   |
| `highlight-db-relay` unhealthy            | its check asks Postgres through the relay: pg-live is down, or the relay is not on `claw-network`                                  | check `claw-pg-live` health first; recreate the relay                                                                              |
| `permission denied for table ...`         | a query outside the role's grants                                                                                                  | a code change without its grant: fix `highlight-worker-grants.constants.ts`, never widen by hand                                   |
| unhealthy, heartbeat old                  | event loop blocked, or the process is shutting down                                                                                | `docker logs`; a CPU-bound loop in Node (not ffmpeg) is a bug                                                                      |
| `OOMKilled true`                          | a decode or render above 3 GiB                                                                                                     | lower the policy's source height or threads, then raise the cap only after measuring                                               |
| `word timing model is not in this image`  | an old image, or a build that lost the model: cuts use estimated times                                                             | rebuild `claw-live-service` and recreate both containers                                                                           |
| `word timing is resting`                  | the aligner failed 3 times in a row (killed for memory, too slow, bad model): cuts use estimated times for 10 min                  | check `OOMKilled` and CPU load; `wordTimingEnabled: false` in the admin policy turns it off without a deploy                       |
| `EACCES` under `/var/lib/claw-highlights` | a volume created before the image made the directories                                                                             | `docker run --rm --user root --entrypoint chown -v claw_highlight-work-data:/v claw-live-service -R 1001:1001 /v` (same for clips) |
| jobs never start, worker healthy          | feature off, kill switch, or disk below the policy floor                                                                           | admin policy; `df -h`                                                                                                              |
| media 502 in the access log               | live-service down (the error log stays quiet for this route)                                                                       | `docker logs claw-live-service`                                                                                                    |

## Disk

Both volumes are plain Docker local volumes on the host disk: **no size quota**, and this infrastructure
does not enforce one. The bounds are designed in the application (the policy's disk budget, admission
before a job starts, the download watchdog, the sweeper); confirm they are built and enabled before raising
limits. A hard cap needs a dedicated filesystem for `/var/lib/docker/volumes/claw_highlight-*`. Never delete
`highlight-clips-data` by hand while clips are inside their download time: they are user data (the API wipes them
itself within about 30 s of the deadline). `claw.sh
reset:credentials` DOES remove the volumes (`claw_highlight-work-data`, `claw_highlight-clips-data`, `claw_highlight-upload-data`) along
with `claw_pg-live-data`: the rows that own the files live in that database, so without it the files are
orphans nobody can reach. Outside that command, files without rows are the sweeper's job.

## Rollback

1. Switch the feature off (admin policy) and cancel running jobs.
2. `docker stop claw-highlight-worker`. A later deploy may start it again: keep the feature off.
3. Revert and deploy. The deployer never removes a service that left the compose file: remove the containers
   deliberately (`docker rm -f claw-highlight-worker claw-highlight-db-relay claw-highlight-egress`). Never
   reverse migrations; never delete the volumes. The deploy recreates live-service without the link network;
   then the empty networks may go: `docker network rm claw-highlight-link claw-highlight-egress
claw-highlight-uplink`. No database was changed, so there is nothing to restore there.
4. **A network setting never changes in place.** Compose keeps an existing network: after editing one, remove
   its containers, then the network, then deploy.
5. Never "fix" a worker that cannot reach something by adding `claw-network` to it. That removes the boundary
   (the compose test fails on it). Switch the feature off instead.

## Security notes

- nginx logs the media route (`/api/v1/highlights/media/<token>`, a short-lived bearer token in the path)
  with a fixed path (`log_format claw_media`), writes only `crit` to the error log there (it quotes the
  request line), and sends `Referrer-Policy: no-referrer` so a media page leaks no URL to another route's
  log ([nginx-reference](../08-runtime-devops/nginx-reference.md)).
- Child processes (ffmpeg, yt-dlp) get only `childEnvironment()` (live-service CLAUDE.md).
- Open gaps: see "What is still open" above.

### Signature updates reach the running scanner

`infra/clamav/freshclam.conf` sets `NotifyClamd /etc/claw-clamav/clamd.conf`, and `infra/clamav/entrypoint.sh` starts
`clamd` first, waits until `clamdcheck.sh` answers, and only then starts `freshclam`. **Both are needed.** `NotifyClamd`
alone is not enough: with `freshclam` started first, its first update landed while `clamd` was still loading, the notify
failed with `Can't connect to clamd on 0.0.0.0:3310: Connection refused`, and `clamd` stayed on the old database with the
new one on disk (measured 2026-12-03 on the pinned image, fresh volume: loaded 28197, disk 28200, more than two minutes
later). With the order fixed the log says `Clamd successfully notified about the update` and the reload takes about 11 s.
The wait gives up after 330 s (`CLAMD_WAIT_SECONDS`: the 180 s start period plus five retries), and at once when `clamd`
exits; either way the container exits and the restart policy starts it again. Check:
`docker logs claw-highlight-clamav | grep -E 'notified|NotifyClamd|correctly reloaded'`.

## Highlight costs and the plan money limit (API side)

live-service sends finished jobs' vendor costs to auth (see the
[service guide](../04-backend/service-guide-live.md)). Log lines carry ids only (`costId`, `jobId`).

| Log line                                | Meaning                          | Action                                                               |
| --------------------------------------- | -------------------------------- | -------------------------------------------------------------------- |
| `platform cost unknown, not sent`       | a call with no final cost        | check the provider's bill if these are many                          |
| `platform cost refused code=...`        | auth will never take this row    | `PLATFORM_COST_CONFLICT` or `VALIDATION_FAILED` is a fault to report |
| `platform cost kept httpStatus=401`     | the inter-service token is wrong | make auth and live read the same `INTER_SERVICE_AUTH_TOKEN`          |
| `platform cost kept httpStatus=404/5xx` | auth is away or older            | deploy or restore auth; rows are sent again by themselves            |

A row waiting: `platform_record_due = true`. A row not sent: its `platform_record_skip`. Do not set rows back to due by
hand unless auth never received them (a repeat of the same request id is harmless).

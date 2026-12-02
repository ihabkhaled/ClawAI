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

Development runs ONE `claw-live-service` with `LIVE_ROLE=all` (everything, both volumes, migrates).
Unset means `api`: that is the service's own default (`app.config.ts`), so a container started without
the variable never runs the Highlight engine inside the API process. An unknown role refuses to start
with exit 64 (`apps/claw-live-service/docker-entrypoint.prod.sh`; the app's config refuses it too).

Mount points: `/var/lib/claw-highlights/work` (sources, audio, frames while a job runs) and
`/var/lib/claw-highlights/clips` (finished clips for 2 hours after their job ends, ADR-249). The image creates both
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
worker is on **two internal networks and nothing else**. All of it is in
`docker/docker-compose.prod.services.yml`; no host firewall rule is needed for it.

```text
                claw-highlight-link (internal)                 claw-network (shared)
  highlight-worker ──┬── live-service:4022 ───────────────────── nginx, auth, chat, ... databases
                     └── highlight-db-relay:5432 ─────────────── pg-live:5432 only
  highlight-worker ──── highlight-egress:3128 ── claw-highlight-uplink ── public internet (80, 443)
                claw-highlight-egress (internal)
```

| Network                 | Settings                       | Members (pinned by the test)                             |
| ----------------------- | ------------------------------ | -------------------------------------------------------- |
| `claw-highlight-link`   | internal, no host address      | `highlight-worker`, `live-service`, `highlight-db-relay` |
| `claw-highlight-egress` | internal, no host address      | `highlight-worker`, `highlight-egress`                   |
| `claw-highlight-uplink` | ordinary bridge (has internet) | `highlight-egress`                                       |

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
another network, when anything else joins one of these three, or when the two options or a sidecar's hardening
go missing. **The proof with real containers** is `node scripts/qa/highlight-worker-network-proof.mjs` (a
throwaway compose project derived from the production files; its header says how to compile first). Run it after
any change to these networks, the two sidecars or the egress guard.

Development has no separate worker (one `claw-live-service` with `LIVE_ROLE=all`), so **development is not
isolated**. Do not process untrusted sources on a development stack that holds real secrets.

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
4. Deploy auth, chat and file-service no later than live-service (their Highlight changes come first). The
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

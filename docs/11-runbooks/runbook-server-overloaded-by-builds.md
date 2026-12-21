# Runbook: production server overloaded or disk full from image builds

## Symptom

- The VPS (8 CPU, 16 GB RAM) is slow or unreachable over SSH; `top` shows CPU
  near 100% and RAM at 85–90%.
- clamd is OOM-killed (uploads fail with `ANTIVIRUS_UNAVAILABLE` —
  [runbook-clamav-unreachable.md](runbook-clamav-unreachable.md)).
- Or: the disk is full, and `docker system df` shows hundreds of GB under
  **Build Cache**.

## Why it happens

Production builds its own images inside `scripts/deploy-prod.sh`. Two causes,
both seen on 2026-09-25:

1. **Every release rebuilt every image.** A `chore(release)` commit rewrites
   `"version"` in ~25 manifests, and the root `package.json` counted as a
   broad-impact change, so each release rebuilt all ~20 images. `history.log`
   showed ~15 full rebuilds on 2026-09-24. Fixed by ADR-123: a manifest whose
   only differences are release versions is no longer a change. A release now
   rebuilds the frontend (its bundle inlines the version) plus whatever its
   feature commits touched.
2. **The build cache was pruned only after a healthy rollout.** Failed deploys
   never pruned; the cache reached 236 GB (220 GB reclaimable). The prune now
   runs before every build, and the deployer cleans dangling images and the
   cache after every deployment, healthy or not
   ([runbook-production-disk-cleanup.md](runbook-production-disk-cleanup.md)).

## Mongo memory is capped (2026-12-15)

mongod's cache was unbounded: it grew to 5 GB during the v1.299.1 build and the kernel killed it (`dmesg | grep -i oom`). Both compose stacks now start `claw-mongodb` with `--wiredTigerCacheSizeGB 1.5` and `claw-mongo-security-watchdog` with `0.5`.

**A deployment never recreates a database, so changing the compose file alone applies nothing.** An operator has to apply it once. Until 2026-12-21 this had not been done, and the release failed (see "BUILD_STALLED" below). Check and apply:

```bash
cd /srv/clawai
docker inspect -f '{{json .Config.Cmd}}' claw-mongodb        # must show --wiredTigerCacheSizeGB
docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml up -d --no-deps mongodb
docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml up -d --no-deps mongo-security-watchdog
```

Each recreate restarts that one database (seconds of downtime, same data volume). Every deployment now prints `WARNING: <service> still runs an older definition` for any database container that is behind its compose file.

## Diagnose

```bash
cd /srv/clawai
top -o %MEM                                  # who holds CPU / RAM right now
docker stats --no-stream | sort -k4 -h       # per-container memory
docker system df                             # Build Cache size + RECLAIMABLE
df -h /var/lib/docker
tail -n 30 .deploy/history.log               # one line per deploy: time, SHA, services
cat .deploy/status.json                      # the rollout in flight, phase, services
ps -ef | grep -E 'buildkit|docker compose build' | grep -v grep
```

A `history.log` line listing every service on a release commit means the full
rebuild is still happening: check that the deployer on the box includes the
release-version filter (`grep -n drop_version_only_changes scripts/deploy-prod.sh`)
and that `python3 --version` works. Without python3 the filter fails safe and
treats every manifest as a real change.

## Recover

1. If a deploy is building right now and the box is starving, let the build
   timeout (`CLAW_DEPLOY_BUILD_TIMEOUT`, 10800 s) or cancel the workflow run; the
   orphan guard aborts the remote build when the SSH session goes.
2. Free the cache (safe: removes only rebuildable BuildKit layers, never
   images, containers or volumes):

   ```bash
   docker image prune -f                                      # dangling images first: they pin cache
   docker builder prune --all --force --max-used-space 10GB   # --keep-storage 10GB on an old CLI
   ```

3. Restart clamd if it was OOM-killed: see
   [runbook-clamav-unreachable.md](runbook-clamav-unreachable.md).
4. Deploy once more if needed with a lower build concurrency:
   `COMPOSE_PARALLEL_LIMIT=1` (default 1, range 1–4). The deploy script passes
   this as Docker Compose's explicit `--parallel` limit and invokes one service
   build per Compose command. Compose/BuildKit still scheduled the full target
   graph together when all services were passed to one command, even with the
   explicit limit. The script keeps the one-hour deadline across all service
   builds and retries only the service whose build hit a transient network error.

Never run `docker system prune` or `docker volume prune` here — they can
delete database volumes.

## Prevent (operator, one-time host change)

Enable dockerd's own BuildKit garbage collection as a second bound that works
even when no deploy runs:

```json
// /etc/docker/daemon.json
{ "builder": { "gc": { "enabled": true, "defaultKeepStorage": "10GB" } } }
```

Then `sudo systemctl restart docker` (in a maintenance window: it restarts
every container). Wrapping the deploy in `nice`/`ionice` does not help: the
build runs inside dockerd/BuildKit, not in the compose client process.

## Release fails: "exceeded the 10800s deployment limit" (or 3600s on older deploys)

**Symptom.** The Release deploy step ends with `docker compose build for <svc>
exceeded the Ns deployment limit; refusing to retry.` and the build log's last
line is `#NN unpacking to docker.io/library/claw-<svc>:latest` (after `exporting
layers ... done`). dockerd logs `session healthcheck failed fatally`, then
`failed to extract layer` when the timeout kills it (run 38560707482, 2026-10-14).

**Cause.** Two different things end with this message. (1) The limit is a budget for
ALL service builds of one deploy, which run one after another; a broad release (every
service rebuilt) used up the old 3600 s budget on 2026-10-14 (runs 38560707482 and
38603092510, the last service being the one named), so the default is now 10800 s.
(2) A wedged BuildKit session in the image export/unpack step (dockerd logs `session
healthcheck failed fatally`), which the stall watchdog below catches after 10 quiet
minutes. Production stays on the previous commit either way (correct); re-run the
same SHA through the Deploy production workflow (`gh workflow run deploy-production.yml
-f target_sha=<sha> -f trigger_source=manual`) and the layers already built are cached.

**What the deploy does now.** `CLAW_DEPLOY_BUILD_STALL_SECONDS` (default 600): a
service build that prints nothing for that long is killed (the build client
process tree only: no cache prune, no daemon restart), logs `BuildKit stalled at:
<last line>` and `retrying <svc> once with a fresh session`, then rebuilds over the
same warm cache. A second stall fails the deploy with `docker compose build
stalled twice` and status code `BUILD_STALLED`. Normal compile failures and
non-transient errors are never retried by this path; the 10800 s cap still applies.

The frontend has its own window, `CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS`
(default 1800): `next build` prints nothing while it compiles, 232 to 283 s on a
healthy host.

**Operator.** If `BUILD_STALLED` appears, read the `Host memory:` lines in the
deploy log first. With free memory, re-run the Release workflow; if it repeats,
restart dockerd in a quiet window (`sudo systemctl restart docker`). With the
memory warning, re-running fails the same way: see the next section.

## Release fails: BUILD_STALLED because the host is out of memory

**Symptom.** A step that is normally silent for minutes (`Creating an optimized
production build ...`) prints nothing past the window, twice (run 50778884483,
2026-12-21). `sar -S -f /var/log/sysstat/sa<day>` shows swap near 100%,
`sar -q` a load far above 8 with many blocked processes, `sar -u` high `%iowait`.

**Cause on 2026-12-21.** `claw-mongodb` was still running without the cache cap
above: about 6 GB, 4.4 GB of it in swap. Swap was 97% full before the deployment
began, so the frontend compile thrashed instead of running. Nothing was wrong
with BuildKit, the network, the disk or the dependency versions.

**Find the consumer (read-only).**

```bash
free -h
grep VmSwap /proc/[0-9]*/status | sort -k2 -rn | head
docker stats --no-stream          # shows resident memory only, not swap
```

Then apply the capped definition ("Mongo memory is capped" above) and re-run.

## References

- [ADR-123](../13-adr/adr-123-release-version-bumps-are-not-deploy-changes.md)
- [PRODUCTION_DEPLOYMENT.md §2.2–§2.3](../PRODUCTION_DEPLOYMENT.md)
- `scripts/deploy-prod.sh` — `drop_version_only_changes`, `cleanup_build_cache`

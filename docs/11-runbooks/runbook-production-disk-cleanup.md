# Runbook: production disk use (target 10-20%), automatic clean-up

Owner order 2026-12-14: production uses about 10-20% of the server's disk, it is cleaned after every
deployment by the deployer, nobody does it by hand, and a clean-up never takes production down.

## What happened (2026-12-14)

The 387 GB disk reached 87%. 265 dangling (untagged) images from old builds held 157 GB and were never
removed: the deployer only bounded the build cache. The cache itself was 101 GB although the deployer asked
for 20 GB (`--keep-storage` is deprecated in current BuildKit and no longer acts as a ceiling, and the
dangling images pinned cache records so they could not be evicted). Fixed by hand, then in
`scripts/deploy-prod.sh` so it cannot come back.

## What runs automatically

After every deployment that started a build (healthy, rolled back, failed or aborted), `cleanup_docker_disk`
in `scripts/deploy-prod.sh` runs, once the result is known and any rollback has finished. The order matters:

1. `docker image prune -f` removes **dangling images only**. Docker keeps a dangling image any container,
   running or stopped, still uses. The previous image of every rebuilt service is tagged
   `<name>:claw-rollback` before the build, so it is never dangling; `:latest` images are tagged too.
2. `docker builder prune --all --force --max-used-space 10GB` bounds the BuildKit cache at 10 GB (a CLI that
   has no `--max-used-space` falls back to `--keep-storage 10GB`). Images go first because they pin cache
   records. The same bound also runs before every build (cache only, no image is removed before a build).
3. One line with the disk use of Docker's root dir (the checkout's filesystem when the root dir is not
   readable): `Docker disk after clean-up: 14% used, 330 GB free (target 10-20% used).` Above 20% used a
   `WARNING: disk use is NN%, above the 20% target` line follows. The deployment still succeeds.

Every step is best effort (a failure is a WARNING, never the deployment's outcome), bounded by a 900 s
timeout (`docker info` included, so a wedged daemon cannot hold the deploy lock), and prints "still running..."
every 30 s so the SSH channel is not dropped. An aborted deployment also kills a prune still running and removes
its temporary file. It never removes
tagged images, containers, networks or volumes. Unused **tagged** images are deliberately left alone: backup
scripts and the security watchdog run images with `docker run` on demand, so an image no container uses today
may be needed tomorrow, and the deployer cannot list them.

**Exception, digest-pinned images.** An image pinned as `name:tag@sha256:...` (`clamav`, the firecrawl
sidecars) has no local tag, so `docker image prune` may count it as dangling. Production is Docker 29.7.1 with
the containerd image store (`docker info` storage driver `overlayfs`). While a container, running or stopped,
uses the image it is kept; an **unused** digest-pinned image may be removed and is pulled again by digest the
next time it is needed. That costs a download, never data (signatures and databases live on volumes).

A deployment that builds nothing (docs-only, scanner config, nginx reload) creates no garbage and does not
run the clean-up; the next one that builds does.

## When the WARNING shows or the disk is high anyway

Safe, in this order, on the server (these are the commands used on 2026-12-14):

```bash
df -h /var/lib/docker                          # where we are
docker system df                               # images / build cache / volumes, with RECLAIMABLE
docker image prune -f                          # dangling images only
docker builder prune --all --force --max-used-space 10GB   # or --keep-storage 10GB on an old CLI
docker system df && df -h /var/lib/docker      # confirm
```

Still above 20%? Read `docker system df -v` and `docker volume ls`: the rest is data (database volumes, the
ClamAV signatures, uploads, logs, backups), which is not the deployer's to remove.
Review old tagged images by eye (`docker image ls`) and `docker rmi <repo:tag>` one you recognise as
retired; never remove a `:claw-rollback` image or one of a compose service.

## Never run

- `docker system prune` (with or without `-a`): removes stopped containers and every unused image,
  including the `:claw-rollback` ones.
- `docker volume prune`, `docker volume rm`: can delete database volumes. Same for `docker network prune`
  and `docker container prune`.
- `docker image prune -a`: removes every image no container uses at this moment.

The deployer never runs any of these, and `tools/__tests__/deploy-prod.test.mjs` fails if it ever does.

## If the cache is still far above 10 GB after a deployment

Run `docker builder prune --help` on the server: it must list `--max-used-space`. If a prune runs but the
cache stays high, `docker buildx du` shows what is held; records still referenced by images are not
evictable, so first look at `docker image ls` for what the cache is pinned by. Tell the owner; do not fall
back to `docker system prune`.

## Related

- [runbook-server-overloaded-by-builds.md](runbook-server-overloaded-by-builds.md): CPU/RAM pressure and the
  2026-09-25 cache incident.
- [PRODUCTION_DEPLOYMENT.md](../PRODUCTION_DEPLOYMENT.md): deployer behaviour; header of `scripts/deploy-prod.sh`.
- [ci-cd-pipeline.md](../08-runtime-devops/ci-cd-pipeline.md): the deploy rehearsal that asserts this clean-up.

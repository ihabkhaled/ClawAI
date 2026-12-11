# Runbook: Node.js runtime below the security floor

**When:** a Node.js security release lands, a build fails with `is below the CVE-2026-111497 floor`,
or you must prove what Node version production actually runs. Decision: [ADR-196](../13-adr/adr-196-node-runtime-floor-is-enforced-at-build-and-deploy.md).

## 1. What runs now (read-only)

```bash
node tools/security/node-runtime-floor.mjs --running      # every claw-* container, exit 1 if any is below the floor
docker exec claw-chat-service-1 node -p process.version   # one container
docker image inspect node:26-bookworm-slim --format '{{.Created}} {{index .RepoDigests 0}}'
```

On production run the same commands on the host that owns `/srv/clawai`. Production state is
**unverified** until you do; the repository cannot prove it.

## 2. A build fails on the guard

The registry copy or the local cache of the base image is older than the fix.

```bash
docker pull node:26-bookworm-slim && docker pull node:26-alpine
docker compose -f docker/docker-compose.prod.services.yml build --pull <service>
```

`deploy-prod.sh` already passes `--pull`. If the pull still returns a vulnerable version, the
registry has not published the fixed tag yet: wait, do not lower the floor.

## 3. Raise the floor after a new Node security release

1. Confirm the new fixed versions on nodejs.org (the release notes, not a third-party summary).
2. Edit `FLOORS` in `tools/security/node-runtime-floor.mjs`.
3. `node tools/security/node-runtime-floor.mjs --sync` (rewrites every Dockerfile guard).
4. Copy the printed `engines` range into root `package.json` and the root entry of `package-lock.json`.
5. Commit. The next deploy rebuilds every service, then recreate and run step 1.

## 4. Third-party images

`claw-firecrawl-api` and `claw-firecrawl-playwright` ship their own Node. They are pinned by digest
in both `docker/docker-compose.prod.services.yml` and `docker/docker-compose.dev.services.yml`.
Since 2026-12-11 both pins carry Node 22.23.5 (API: upstream `2.11.946`; Playwright: `latest` of that
day). The older pins ran 22.23.3 and 22.23.2, below the fix (22.23.4).

To repin when a floor moves, for `firecrawl` and `playwright-service`:

```bash
docker buildx imagetools inspect ghcr.io/firecrawl/firecrawl:latest     # the current digest
docker pull ghcr.io/firecrawl/firecrawl@sha256:<digest>
docker run --rm --network none --entrypoint node ghcr.io/firecrawl/firecrawl@sha256:<digest> --version
```

Put the new digest in both compose files, then run
`./scripts/claw.sh service:recreate firecrawl-playwright firecrawl-api` and
`node tools/security/node-runtime-floor.mjs --running`. A healthy container is not enough: scrape a
page too (`scraper-egress` must be running; the API publishes no host port):

```bash
docker exec claw-firecrawl-api node -e "fetch('http://localhost:3002/v2/scrape',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:'https://example.com/',formats:['markdown']})}).then(r=>r.text()).then(t=>console.log(t.slice(0,300)))"
```

Upstream `2.11.946` has no `/v1` routes (they answer 404) and `/v2/scrape` answers 400 to a body key
it does not know, `maxAge` included. research-service calls `/v2/scrape` only.

## 5. A recreated container must not lose work

Recreating chat-service interrupts live streams. Do it at low traffic; the stream bus replays from
Redis on reconnect (see the three-workstreams plan for the limits of that replay).

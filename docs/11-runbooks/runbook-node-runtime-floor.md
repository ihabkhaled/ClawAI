# Runbook: Node.js version and security floor

**When:** a Node.js security release lands, the weekly check reports a newer security release, a build fails on the Node
guard, or you must prove what Node version production actually runs. Decisions:
[ADR-330](../13-adr/adr-330-the-node-version-lives-in-nvmrc.md) (where the version is written) and
[ADR-196](../13-adr/adr-196-node-runtime-floor-is-enforced-at-build-and-deploy.md) (why a floor is enforced).

## Bump Node

```bash
npm run node:bump -- x.y.z   # writes .nvmrc and docker/node-runtime.yml
npm run node:check           # fails if anything drifted
```

Commit and push. The deploy rebuilds every service. Steps and traps:
[skills/bump-the-node-version](../../skills/bump-the-node-version.md). Never write a version anywhere else.

## 1. What runs now (read-only)

```bash
node tools/security/node-runtime-floor.mjs --running      # every claw-* container, exit 1 if any is below the floor
docker exec claw-chat-service-1 node -p process.version   # one container
```

On production run the same commands on the server that runs the stack. Production state is **unverified** until you do;
the repository cannot prove it. The expected version is the one in `.nvmrc`.

## 2. A build fails

- `NODE_VERSION` is empty: the build did not get the argument. Build through compose, or pass
  `--build-arg NODE_VERSION=$(cat .nvmrc)`. In compose, the service needs the `extends` of `node-runtime.yml`.
- The guard reports a different Node: the local or registry copy of the base image is not the named version. Pull it again
  (`docker pull node:<version>-bookworm-slim`) and rebuild with `--pull`. `deploy-prod.sh` already passes `--pull`.
- The tag does not exist yet: wait for the registry. Do not lower the floor or the version.

## 3. Raise the floor after a new Node security release

1. Confirm the fixed versions on nodejs.org (the release notes, not a third-party summary).
2. Edit `FLOORS` in `tools/security/node-runtime-floor.mjs`. The floors now are 22.24.0, 24.24.0 and 26.15.1.
3. `npm run node:bump -- x.y.z` with a version at or above the floor (`--sync` and `--check` refuse a lower one).
4. Copy the printed `engines` range into root `package.json` and the root entry of `package-lock.json`.
5. Commit and push. After the deploy, run step 1.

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

### Checked 2026-12-24

- Firecrawl: upstream `latest` of both images still ships Node 22.23.5. Nothing newer to repin to; the pins stay.
- ClamAV `1.5.5`: repinned to the rebuilt index `sha256:cae7b04f62d6...` (11 fixable HIGH findings before, none after,
  trivy 0.77.0). Proof: [runbook-clamav-unreachable](runbook-clamav-unreachable.md).
- Crawl4AI `0.9.4` to `0.9.6` (released 2026-11-20): fixable CRITICAL/HIGH findings 66/891 to 42/546, none new. Run on a
  throwaway internal network behind our egress proxy (development image of `scraper-egress`) with our `config.yml`:
  health ok, two public pages scraped, 401 without the token, internal and metadata addresses refused, no route out
  without the proxy. The compose files pin the index digest that was run. The image is larger (8.3 GB on disk, was 6.1 GB): check free disk before a release pulls it.
  The upstream default `config.yml` differs from 0.9.4 only in the unused LLM provider and one comment. `0.9.7` was not
  taken: it was released on the day of the check.
- Prometheus `v3.5.0` to `v3.5.5`: started on a volume written by `v3.5.0`; a stored block and the samples from before
  the upgrade are still returned, no error or warning in its log.
- Grafana `grafana-oss:12.1.1` to `grafana:12.1.10-security-01`: started on a volume written by `12.1.1`; a folder and a
  dashboard made before are still there, health `ok`. Line 12.1 gets no newer patch.
- Not checked: any of these on the running stack or in production, and arm64.

## 5. A recreated container must not lose work

Recreating chat-service interrupts live streams. Do it at low traffic; the stream bus replays from
Redis on reconnect (see the three-workstreams plan for the limits of that replay).

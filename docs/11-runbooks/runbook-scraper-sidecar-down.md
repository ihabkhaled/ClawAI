# Runbook: a web scraper sidecar is down (Crawl4AI / FlareSolverr / Firecrawl)

## Symptom

- Admin status page: **Web scraper: Crawl4AI** (or FlareSolverr / Firecrawl)
  reads **Down**; research-service itself stays Operational.
- `claw_service_up{service="crawl4ai"} == 0` (or `flaresolverr` / `firecrawl`).
- research-service `/api/v1/health` answers `status: "degraded"` with
  `services.<key>: "down"`. HTTP is still 200.

Research keeps working: the fetch escalation chain (ADR-121) skips a tier that
fails. What is lost is the pages only that tier could open (JS challenges,
heavy SPAs), so hard sites fall through to the reader proxy or the archive.

**Disabled is not down.** A sidecar whose `fetch_strategy_configs` row is off
reads **Disabled**, has no metric series and is never probed. That is the
seeded default; nothing to fix.

## How it is measured

research-service (on each sidecar's own network) probes each ENABLED sidecar once per 15 s
at most, 2 s timeout, no credential: Crawl4AI `GET /health`, FlareSolverr
`GET /`, Firecrawl `GET /`, against the row's `publicConfig.baseUrl`.
health-service lifts `services.<key>` into a row (`DEPENDENCY_PROBES`); it never
connects to a sidecar itself.

## Diagnose

```bash
docker exec claw-research-service wget --no-check-certificate -qO- https://localhost:4016/api/v1/health
docker ps -a --filter name=claw-crawl4ai --filter name=claw-flaresolverr --filter name=claw-firecrawl
docker logs --tail 50 claw-crawl4ai        # or claw-flaresolverr / claw-firecrawl-api
docker logs claw-research-service 2>&1 | grep "SidecarHealthService" | tail
grep CLAW_SCRAPER_PROFILES .env            # is the sidecar's compose profile started at all?
```

Common causes, in order seen:

1. **Enabled in the DB, container never started.** The row was switched on but
   its compose profile is not in `CLAW_SCRAPER_PROFILES`, so the container does
   not exist. Either start the profile (`./scripts/claw.sh up` after adding it)
   or disable the row again.
2. **Crawl4AI without `CRAWL4AI_API_TOKEN`.** Since 0.9.2 the server binds
   loopback only when no token is set, so research-service cannot reach it and
   it reads Down. Set the same token for both (see service-guide-research).
3. **Out of memory.** Browsers are heavy; check `docker stats` and
   `docker inspect <container> --format '{{.State.OOMKilled}}'`. `claw-firecrawl-playwright` restarting now and then is
   its healthcheck replacing a dead Chromium (docker guide, "Firecrawl's limits"); restarting every minute is a fault.
   `claw-firecrawl-api` at 100% CPU and not answering is frozen on one page; it is replaced after about 4 minutes. If not:
   `docker exec claw-firecrawl-api node -e "process.kill(-1,'SIGKILL')"` (a plain `docker stop` waits for the frozen page).
4. **An admin typed a wrong `baseUrl`.** A metadata host or non-http(s) value is
   refused and reads Down. Check the row.

## Sidecar up, but it loads no page

The sidecars have no route of their own to the internet: everything goes through `scraper-egress`
(ADR-121 amendment 2026-12-10). If every sidecar fetch fails while the sidecars are healthy, check it:

```bash
docker ps -a --filter name=claw-scraper-egress     # must be running and healthy
docker logs --tail 50 claw-scraper-egress          # logs counts of refused internal destinations only
docker restart claw-scraper-egress
```

A page on a port other than 80 or 443, or on a private address, is refused there on purpose.

If only crawl4ai fails, only on some sites, with `ERR_TUNNEL_CONNECTION_FAILED`, check its address order (2026-12-25).
The first line must be an IPv4 address; if not, `/etc/gai.conf` is not mounted and the container must be recreated:

```bash
docker exec claw-crawl4ai getent ahosts www.wikipedia.org | head -1
```

## Firecrawl up, but it cannot reach its own stores

`claw-firecrawl-api` logs `ENOTFOUND firecrawl-redis` (or `-rabbitmq`, `-postgres`). Its stores are on
`claw-firecrawl-data`, which only they and the API join (ADR-121 amendment 2026-12-11). A release that stopped half way
can leave some containers on the old network and some on the new one.

```bash
for c in api redis rabbitmq postgres; do
  docker inspect claw-firecrawl-$c --format '{{.Name}} {{range $n, $v := .NetworkSettings.Networks}}{{$n}} {{end}}'
done
```

Expected: the API on `claw-firecrawl-data` and `claw-scraper-firecrawl`, each store on `claw-firecrawl-data` only.
Otherwise recreate all five in one command (the Postgres data and the RabbitMQ volume are kept; never add `-V`):

```bash
cd /srv/clawai   # local checkout: ./scripts/claw.sh service:recreate <the five names>
sudo docker compose --env-file .env -p claw --profile firecrawl \
  -f docker/docker-compose.prod.databases.yml -f docker/docker-compose.prod.services.yml \
  up -d --no-build --no-deps --force-recreate \
  firecrawl-api firecrawl-playwright firecrawl-redis firecrawl-rabbitmq firecrawl-postgres
```

The other sidecars and research-service are not on that network on purpose. Do not `docker network connect` them.

## Fix

- Restart the sidecar: `docker restart claw-crawl4ai` (etc.).
- Or turn the tier off until it is fixed — it then reads Disabled:
  `PATCH /api/v1/research/fetch-strategies/CRAWL4AI` `{ "enabled": false }`
  (admin session).

## Verify

`/api/v1/health` on research-service shows `services.<key>: "up"` and
`status: "ok"`; within one health snapshot (~15 s) the status page row is
Operational.

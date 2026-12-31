# Skill — add, enable or prove a fetch strategy

Use when research-service keeps failing to read a site, when you add a new
way of fetching (a client, a renderer, a sidecar), or when you turn on one of
the sidecars. Decision: [ADR-121](../docs/13-adr/adr-121-pluggable-fetch-strategy-layer.md) ·
tool survey: [`docs/research/scraping-tools-survey.md`](../docs/research/scraping-tools-survey.md) ·
code: `apps/claw-research-service/src/modules/fetch/`.

## First: is it really blocked, or refused?

Read the `fetch.attempt` / `fetch.failed` lines in research-service's log —
they name every tier tried and the signal each got. If the trail ends in
`AUTH_REQUIRED`, `LEGAL_UNAVAILABLE`, `CAPTCHA` or a `fetch.refused
reason=robots_disallow`, the site said no. Nothing in this skill changes
that, and no new strategy may (rule 50, prohibited list).

## Enable a shipped sidecar (Crawl4AI, FlareSolverr, Firecrawl)

1. Add it to `CLAW_SCRAPER_PROFILES` in `.env` (e.g. `crawl4ai,flaresolverr`).
   **Crawl4AI only:** `CRAWL4AI_API_TOKEN` must be set in the same `.env`
   (installers generate it; by hand `openssl rand -hex 32` on the host —
   never paste one from a chat or a log). Crawl4AI ≥ 0.9.2 binds `0.0.0.0`
   and requires `Authorization: Bearer` only when it is set; without it the
   sidecar listens on its own loopback, the healthcheck still passes, and
   research-service gets `ECONNREFUSED`. research-service must be recreated
   too (it reads the token from `.env` at boot): `service:recreate`, not
   restart. Proof: `docker logs claw-crawl4ai` no longer says "ephemeral
   token for this loopback session".
2. `./scripts/claw.sh up` — creates only the named sidecars, on the isolated
   own network (`scraper-<name>`, internal, with `scraper-egress` at its `.2` and the
   sidecar's `dns:` pointing there; Firecrawl's three stores on `firecrawl-data`, which
   only `firecrawl-api` shares with them). Wait for `docker ps` to show it
   healthy. A sidecar with private stores gets the same split: its stores never
   join its page-loading network. A new sidecar gets its own network, never a shared one
   (`tools/__tests__/egress-isolation-network.test.mjs`).
3. Enable it DB-level as an admin:
   `PATCH /api/v1/research/fetch-strategies/CRAWL4AI {"enabled": true}`
   (`GET /api/v1/research/fetch-strategies` lists every tier's state).
4. Prove it: the next fetch that escalates that far logs
   `fetch.served kind=CRAWL4AI …`.

On production, `CLAW_SCRAPER_PROFILES` in `/srv/clawai/.env` is also what
`scripts/deploy-prod.sh` reads: an unnamed sidecar is never built, started or
health-waited by a release. A NEW sidecar profile must be added to the
accepted list in both `scripts/claw.sh` and `resolve_active_profiles` in
`scripts/deploy-prod.sh` — the 2026-09-25 incident was a profile the deploy
script did not know.

Firecrawl's database must be named `postgres`: its `010-nuq.sql` init creates
the `pg_cron` extension, which installs only there. With any other name the
first init aborts, the data dir is kept, every later start "skips
initialization", and `claw-firecrawl-api` crash-loops on `42P01 relation
"nuq.queue_scrape" does not exist` (prod, 2026-09-25). Repair in place:
`docker exec claw-firecrawl-postgres psql -U firecrawl -d postgres -f
/docker-entrypoint-initdb.d/010-nuq.sql`.

Turning one off is the reverse: `{"enabled": false}` first, then drop it from
the profile list and `claw.sh up`.

## Add a new strategy

1. **Wrap the library** (rule 13) in `src/common/utilities/<name>.utility.ts`.
   A CommonJS package is imported by its default export (rule 13 §6).
2. **Add the enum value** to `FetchStrategyKind` in `prisma/schema.prisma`,
   plus a migration (`ALTER TYPE "FetchStrategyKind" ADD VALUE …`), then
   `npx prisma7 generate`.
3. **Implement `FetchStrategyAdapter`**: `readonly kind`, `fetchPage(request)`,
   optional `supports(url)`. Rules every adapter follows:
   - HTTP it does itself goes through `followRedirectsSafely` with a client
     that does NOT follow redirects (each hop SSRF-checked before it is sent);
   - HTML ends in `extractPageContent` (one extraction for every tier);
   - it returns the real status and never decides "blocked" — the classifier
     and `escalation-policy.utility.ts` do;
   - a third-party service only receives `assertPublicThirdPartyUrl` URLs;
   - per-call config comes from `request.strategyConfig`, never mutable state.
4. **Register**: `FetchModule` providers, `FetchStrategyRegistryService`
   constructor list, and the three maps in `fetch-strategy.constants.ts`
   (tier, default-enabled, timeout) — plus `STRATEGIES_TOUCHING_ORIGIN` /
   `STRATEGIES_RENDERING_JAVASCRIPT` membership, which the policy reads.
5. **Default disabled** unless the owner decided otherwise. The seeder never
   overwrites a row an admin already edited.
6. **Test** the adapter (mock `fetch`/the wrapper) and add a policy case if its
   eligibility differs from its neighbours.
7. **Gate scoped** in `apps/claw-research-service`: `npm run typecheck`,
   `npm run lint`, `npm test`, `npm run build`.

## Prove it live (rule 44)

Dev containers compile the MAIN checkout's `src`, so a worktree cannot be
proven with `service:rebuild`. Build the prod image from the tree you are
proving and run it beside the stack on the same networks:

```bash
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" -f apps/claw-research-service/Dockerfile -t claw-research-service:verify .
docker run -d --name claw-research-verify --env-file <path to the stack's .env> \
  -v <certs dir>:/certs:ro --network claw-network claw-research-service:verify
docker network connect claw-scraper-crawl4ai claw-research-verify   # one per running sidecar's network
```

Then POST `/api/v1/research/fetch` to it with an admin bearer and read
`docker logs claw-research-verify | grep fetch.served`. Useful fixtures (all
checked 2026-09-25): `https://quotes.toscrape.com/js/` (JS-only →
HEADLESS_BROWSER), `https://www.fiverr.com/` (403 to Node's TLS, 200 to impit
→ HTTP_TLS_IMPERSONATE), `https://en.wikipedia.org/w/index.php?title=X`
(robots Disallow → 403 `FETCH_ROBOTS_DISALLOWED`),
`https://en.wikipedia.org/wiki/Web_scraping` (→ OFFICIAL_API).

## Common mistakes

- Letting a client follow redirects itself (`redirect: 'follow'`,
  `followRedirects: true`) — the request to the unsafe hop is already sent.
- Seeding a strategy enabled "to test it" and shipping that.
- Reading `rawHtml`-less results as shells: `EMPTY_JS_SHELL` needs script-driven
  markup; a short static page is fine as it is.
- Adding a Readability/Turndown call of your own instead of `extractPageContent`.

# Service Guide: Research Service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-research-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Ended or never granted trial

An account that chat refuses with `PLAN_TRIAL_EXPIRED` also starts no new Deep research job here. The check is the entitlements
read chat uses (without `enforceTrial=false`), so administrators and admin-given plans pass, bought credit changes
nothing, and the answer carries the same code. Running work finishes and saved results stay readable. An unreachable auth-service answers 503 and starts nothing.

## What It Is

`claw-research-service` (port **4016**, DB `claw_research`) owns the dynamic search/fetch/scrape/clone/evidence layer described in `.claude/clawai_full_search_orchestration_prompt_pack/`. Phase 1 lands the **dynamic search provider registry** and **search execution**; later phases layer fetch, evidence bundles, workflows, and chat/router integration on top.

## Why a new service

The existing chat-service calls models directly. Search/fetch/scrape/clone are orthogonal to that — they are stateful (runs, cache), policy-gated (SSRF, domain rules, robots), and shared across workflows. Keeping them in chat-service would hard-wire research into one path. A dedicated service lets any other service (chat, agent, workspace) consume the same research primitives through a versioned API.

## Phase 1 — what shipped

### Data model

- `SearchProvider` — kind (`TAVILY`/`OLLAMA_WEB`/`SEARXNG`/`EXA`/`FIRECRAWL`/`BRAVE`/`SERPAPI`/`GENERIC_HTTP`), name, baseUrl, `encryptedSecret` (AES-256-GCM), `publicConfig`, priority, allow/block domain lists, timeout, status.
- `SearchRun` — per execution: user, query, status (`RUNNING`/`COMPLETED`/`FAILED`), result count, latency, error message, normalized results payload.

Both tables plus enums are defined in `apps/claw-research-service/prisma/contract.prisma`; the baseline migration in `prisma/migrations/app/` creates and seeds them.

### Adapters

`SearchAdapter` interface: `kind`, `healthCheck(context)`, `search(request, context)`. One implementation per kind (Tavily, Ollama Web, SearXNG, Exa, Firecrawl, Brave, SerpApi); the first three:

| Kind         | Adapter                  | Notes                                                                                                                                                                  |
| ------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TAVILY`     | `TavilyAdapter`          | `apiKey` credential required. POST `/search`; honours `searchDepth`, `includeDomains`, `excludeDomains`.                                                               |
| `OLLAMA_WEB` | `OllamaWebSearchAdapter` | Optional `apiKey` Bearer; without one it borrows the Ollama connector's key (see below). POST `/api/web_search`. Scores by result index (no native score in response). |
| `SEARXNG`    | `SearxngAdapter`         | Optional basic auth. GET `/search?format=json`. Respects `language` + `timeRange` filters.                                                                             |

**The provider kinds catalogue (slice sp-kinds-catalogue, 2026-12-17).** One place describes every kind:
`modules/search/constants/provider-kinds.catalogue.ts` (label, short brand, default base URL, key `REQUIRED`/`OPTIONAL`,
accepted `publicConfig` fields, ranking defaults). Two read routes, declared before `:id`: `GET /research/search-providers/kinds`
(any researcher: kind, label, brand, purpose) and `GET .../kinds/details` (admin + `ADMIN_SYSTEM_VIEW`: also default URL, key rule,
fields, and for SERPAPI the `engines` of `SERPAPI_ENGINES` with label, query parameter, results key, paging style and whether country and language are sent). The old score maps in `search.constants.ts` are gone:
AUTO ranks by `providerScore` = the row's own `publicConfig.score` / `fetchExtractScore` (whole numbers 0-1000, checked by the
create/update DTO) else the kind's catalogue default (same numbers as before; a kind with no entry ranks 10). The frontend no longer
holds kinds, labels, default URLs or brands: it reads these routes and shows a readable fallback for a kind it is not told about.
`ACTOR_RUN` is not listed until its adapter exists.

**Google is a SERPAPI row on the Google engine.** `isGoogleProvider` is true for a SERPAPI row whose `publicConfig.engine` is
missing or `google`. A SERPAPI row of any other engine is an ordinary provider: never chosen by `findGoogleProvider`, not limited by
the Google budget, route or paging, left in when the Google budget is 0, and not counted by `googleCountsOf` (outcomes carry
`google`; an outcome without it falls back to the kind). Its calls still go through `onNetworkCall`, so the SerpApi usage count covers it.

**The Ollama web key (2026-11-29).** A provider row without its own secret borrows the key of the
Ollama connector (`OllamaConnectorKeyClient`, connector-service internal config, cached 60 s).
It borrows only when BOTH the provider's base URL and the connector's are `ollama.com` over https
(empty means the cloud), so a custom address never receives the key. connector-service down or no
cloud connector: the search runs keyless, as before. Before this, production sent every Ollama
web search unsigned: ollama.com answered 401 and the results were scraped from DuckDuckGo/Bing.
Proof: `scripts/qa/live-ollama-search-key.mjs`.

Every adapter returns the same normalized `SearchResult` shape (`id`, `title`, `url`, `snippet`, `publishedAt`, `freshness`, `score`, `providerKind`) so the service layer can merge or re-rank results across providers.

### Automatic search runs every provider in parallel (ADR-210)

`POST /research/search` without `providerId` is `mode: 'AUTO_ALL'`: all enabled + ACTIVE providers (any count) run at once and the response is built only after every one has succeeded, failed or hit its bound (`min(timeoutMs, SEARCH_AUTO_CEILING_MS = 20 s)`). No quorum, no early return. With `providerId` it is `mode: 'EXPLICIT'`, unchanged.

- Response (additive): `mode`, `providers[]` (`name`, `kind`, `status` `OK|FAILED|TIMEOUT|SKIPPED`, `latencyMs`, `resultCount`, `errorCode`). Merged results carry `providers: string[]`. `latencyMs` is the slowest provider.
- Merge: score from the rank inside each provider's list, canonical-URL dedupe, +0.05 per extra provider that found it.
- One or more providers down is tolerated and reported. All down: run `FAILED`, `SEARCH_FAILED` 502, no second round of calls.
- 429 `PROVIDER_RATE_LIMITED`, 401/403 `PROVIDER_AUTH_FAILED`, 5xx/network `PROVIDER_UNAVAILABLE`, bound `SEARCH_TIMEOUT`.
- Breaker (this process only): 3 consecutive failures, `SKIPPED` for 30 s, then one half-open probe; if all are open all are tried. A quota refusal keeps it out for 15 minutes (see "provider replies, old rows and quota refusals").
- Billing: one `WEB_SEARCH` unit per adapter call, so N units per search (Ollama Web may add up to 2 for its parallel DuckDuckGo/Bing fallbacks). The plan's rule is enforced (see "The web search and web fetch allowance"). No seeded plan caps it; a `LIMITED` number counts provider calls, not searches.
- Log line per provider: `search.provider run= provider= kind= status= latencyMs= results= code=`.

### Services

- `SearchProviderService` — CRUD, secret encryption/decryption, `testConnection()` that runs the adapter's `healthCheck` and records `lastValidatedAt`/`validationError` on the provider row.
- `SearchExecutionService` — no `providerId`: calls EVERY enabled + ACTIVE provider in parallel and waits for all (see below); `providerId`: that one provider. Creates a `SearchRun`, applies each provider's domain allow/block policy, ends the run `COMPLETED` or `FAILED` (never left `RUNNING`).
- `SearchProviderHealthService` — per-process circuit breaker and per-provider outcome counters.

### API

All under `/api/v1/research/…`:

- `search-providers` CRUD + `:id/test`; the list and `:id` are admin-only; `search-providers/choices` serves the chat picker (id, name, kind only).
- Admin, audited: `search-provider-templates` (list, `:id` read, `PATCH :id` edit or switch off; audited), `search-providers/from-template`, `vendor-key`, `:id/duplicate`, `:id/usage`, `:id/archive`, `:id/clear-credit` (skill `add-a-search-provider-from-a-template.md`). A 402-style "out of credit" reply sets `creditExhaustedAt`, skips the row and raises one audit event. `costMicroUsdPerCall` feeds the research cost ledger.
- `search` (POST) to execute.
- `search/runs` (GET list, GET one) for the caller's history.

Secrets are never echoed: `SanitizedSearchProvider` replaces `encryptedSecret` with `hasSecret: boolean`.

### Security (Phase 1)

- Auth enforced via the shared `AuthGuard`; admin-only writes via `RolesGuard` + `@Roles(UserRole.ADMIN)`.
- SSRF/URL safety utility and pino redaction are scaffolded from the workspace-service pattern. `baseUrl` in provider creation is zod-validated as a URL; future phases will add per-request URL safety checks in the fetch layer.
- Per-provider `allowlistDomains`/`blocklistDomains` filter results before they hit the response body.

### Tests

- `search-adapter.factory.spec.ts` — provider mapping + error codes (3 tests).
- `tavily.adapter.spec.ts` — health + normalization + error paths (6 tests).
- `ollama-web.adapter.spec.ts` — health + ranked results (3 tests).
- `searxng.adapter.spec.ts` — normalization + error paths + missing baseUrl guard (3 tests).
- Shared `search-adapter-contract.ts` enforces the minimum surface of every adapter.

Total: **22/22 green** on the new service.

## A URL in the intent is opened, not searched for

`ResearchManager.run` calls `detectUrlsInText(dto.intent)` **before** the search
step, and fetches what it finds directly.

This closes the platform's largest capability gap. Until 2026-09-10 there was no
code path anywhere that took a URL out of a prompt and fetched it. The fetcher,
its SSRF guard, its domain policy and its cache were all real and all wired
exclusively downstream of a keyword search, so `summarize
https://example.com/post` reached the search engine as a query that happened to
contain a URL. Measured that day, the prompt returned an Adobe product page, a
Facebook group post and a Medium tutorial — and never opened the link.

The pipeline is now:

1. `fetch.direct` — the URLs the user wrote, at most `DIRECT_FETCH_MAX_URLS`
   (3), through `FetchService`. Recorded as `web_fetch` **and**
   `web_fetch:user_url`.
2. `search` — unchanged. A prompt is rarely only a link, and the surrounding
   question usually still needs search.
3. `fetch` — the top search hits, **minus any URL already fetched in step 1**,
   so no page is opened twice in one run.
4. `extract` — over the union of both fetch sets.

Three properties are load-bearing:

- **A pasted page takes `DIRECT_FETCH_CONFIDENCE` (1).** The bundle sorts by
  confidence and then caps at `EVIDENCE_MAX_ITEMS`, so a pasted link scoring
  like an ordinary search hit could be trimmed out of the very bundle it was the
  point of.
- **`SEARCH_ONLY` fetches nothing and says so.** That workflow was chosen and
  priced as a run that does not open pages. A pasted link there produces a
  warning naming the URL and a `fetch.direct` trace entry marked `skipped`.
  Quietly fetching would change what the user paid for.
- **`FetchService` gained a caller, not a rival.** The SSRF guard, the domain
  policy and the cache are untouched. A page the policy refuses becomes a
  warning, never an exception to the policy.

Detection is deliberately conservative, because anything it returns will be
fetched: absolute `http`/`https` only, parsed by the platform's own `URL`;
`javascript:`, `data:`, `file:` and `vbscript:` rejected explicitly rather than
by accident; trailing sentence punctuation trimmed, because
`https://example.com/post.` and `(https://example.com/a)` are what people type.
A bare domain is left to search — it is a search term, not a link.

Decision and costs:
[ADR-091](../13-adr/adr-091-user-urls-are-opened-not-searched.md).
Constraint: [rules/41](../../rules/41-web-evidence-truthfulness.md).

## An intent is not a query

`ExecuteResearchDto.intent` is capped at `RESEARCH_MAX_INTENT_LENGTH` (8,000).
The **search query** derived from it is clamped separately to
`SEARCH_MAX_QUERY_LENGTH` (500) by `clampSearchQuery`, on a word boundary, and a
warning records that it happened.

Both were the same constant until 2026-09-11, and the consequence was worse than
it sounds: a prompt over 500 characters 400'd the entire run, chat-service
swallowed that to `null`, no transcript and no warning were produced — and
because the model is only told browsing happened when evidence or warnings
exist, it was then told nothing at all and refused. **Research was silently
disabled by writing a long message.**

The order matters. URLs are detected from the FULL intent, before the clamp, so
a link near the end of a long prompt is still opened.

## The provider the user picks is the provider that runs

`providerId` travels: DTO → `ParallelResearchOptions` / `ResearchEnrichInput` →
`POST /research/search`. research-service reads the field's **presence** as an
explicit choice, so it is omitted rather than sent as `undefined` when the user
chose nothing — sending the key with no value would look like a choice.

It was dropped in two independent places until 2026-09-11: the compare call site
never read `dto.researchProviderId`, and `enrichForOrchestration` received it and
did not pass it on. Meanwhile both transcripts recorded the requested provider,
so the UI reported a provider that had never executed.

Transcripts now record what **answered** — `providerId` and `providerName` come
back from the search response — falling back to the request only when the run
reported none. A fallback becomes a warning: it is not a failure, but it is a
different answer than the one asked for.

## The SSRF boundary

`assertSafeOutboundUrl` guards every outbound fetch. It rejects:

- any protocol that is not `http:`/`https:`
- embedded credentials (`https://user:pass@host/`), a redirect-laundering trick
- **every cloud metadata endpoint**, unconditionally — AWS/OpenStack/Azure
  (`169.254.169.254`), GCP (`metadata.google.internal`), Alibaba
  (`100.100.100.200`), Oracle (`192.0.0.192`)
- private and loopback addresses in **every spelling a URL parser accepts**:
  `127.0.0.1`, `2130706433`, `0x7f.0.0.1`, `0177.0.0.1`, `127.1`, `[::1]`,
  `fd00::/8`, `fe80::/10`, `::ffff:127.0.0.1`
- every IPv6 address outside global unicast (`2000::/3`: IPv4-compatible `::/96`,
  site-local `fec0::/10`, SRv6 and unassigned space among them), and inside it
  `2001::/23`, `2001:db8::/32`, `2002::/16` (6to4, whole) and `3fff::/20`.
  `::ffff:0:0/96` and `64:ff9b::/96` are judged by the IPv4 address they carry.
  The table is `packages/shared-utilities/src/network-address/`
- a trailing root dot (`localhost.`, `vault.internal.`) names the same host, and a
  metadata endpoint stays blocked when an IPv6 address carries it, allowlisted or not
- internal-only name suffixes (`.internal`, `.local`, `.lan`, `.home.arpa`) and
  bare LAN labels with no dot (`http://router/`, `http://claw-auth-service/`)
- carrier-grade NAT (`100.64/10`), which reaches other tenants on shared hosting
- multicast and reserved space (`224/4` and above)

**Private addresses are reachable only when the operator named the host in
`RESEARCH_DOMAIN_ALLOWLIST`.** Until 2026-09-11 `HttpFetchAdapter` passed
`allowPrivateHosts: true` unconditionally, reasoned as "self-hosted deployments
may legitimately fetch internal resources". That was defensible while every URL
came from a search provider. It stopped being defensible the moment a user's own
URL reached the same code path — it accepted `http://127.0.0.1:4001/…` and
service names on the internal Docker network, fetched them, and put the body
into a model's prompt. The allowlist is deny-by-default and grants one host
rather than the whole private network.

**Redirects are re-checked.** `fetch` follows them, so the pre-flight check
proves nothing about where the body actually came from: a public page that 302s
to a metadata endpoint passes the first check and fails the second.

**The domain lists follow redirects too (2026-12-31).** The operator's lists and the admin block list are asked again
on every hop of the plain and impit tiers before it is requested (`assertHopNotBlocked`), and for the address any tier
ended on (`enforcePolicyAfterRedirect`), before the page is stored or served. A link the user pasted (`USER_LINK`)
keeps its robots.txt exception and nothing else. A cached page is judged by its final address as well, so a site
blocked later is not served from the cache. The refusal stays 403 `DOMAIN_BLOCKED` or `DOMAIN_NOT_ALLOWED`.

**DNS rebinding (TD-031, closed).** `followRedirectsSafely` resolves each hop's
host once (`dns-guard.utility`), refuses it when any answer is non-public
(`ip-address.utility` works on address bytes, so every IPv4-mapped spelling,
CGNAT, link-local, multicast and metadata address is covered), and gives the
send function that exact address. `pinnedFetch` connects to it with a custom
`lookup`, keeping `Host` and TLS SNI. Tests replace `hostResolution.resolve`;
the vitest setup stubs it so unit tests never touch DNS.

**The pin is only real on a fresh connection (ADR-245, 2026-12-01).** `pinnedFetch` used Node's default agent. Node 24
keeps its sockets alive and hands one back for the same host and port without calling `lookup`, so a socket another
client had opened could carry the pinned request to an unchecked address (reproduced). It now sends through
`sendPinnedRequest` from `@claw/shared-utilities` (`agent: false`, no environment proxy).

**The pinned egress proxy (ADR-245).** The `impit` TLS-impersonation tier (also the robots.txt retry) resolves names
itself, so it is sent through one proxy per process (`common/utilities/research-egress-proxy.utility.ts`,
`startPinnedEgressProxy`, loopback only). Every connection it opens is resolved once, every answer judged, and made to a
checked address: each redirect hop included. A `CONNECT` is a byte tunnel, so impit's TLS fingerprint reaches the site
unchanged. A host on `RESEARCH_DOMAIN_ALLOWLIST` may be private there; metadata never. A proxy that cannot start fails
the fetch: there is no unproxied path.

**The headless browser is its own container (2026-12-12, ADR-292).** Chromium no longer runs inside research-service.
`research-browser` (the same image, `node dist/browser-server.main.js`, built by `src/browser-server.main.ts`) runs
`chromium.launchServer` on port 3300 and nothing else; `HeadlessFetchAdapter` connects with
`chromium.connect(HEADLESS_BROWSER_ENDPOINT)` (`ws://research-browser:3300/browser`, constants in
`headless-fetch.constants.ts`) and reconnects after a `disconnected` event. The container is on the internal network
`research-browser-link` with research-service and `scraper-egress` only, holds no secret and no `env_file`, and its one
variable is `HEADLESS_EGRESS_PROXY` (the proxy's address on that network). Launch options (`buildHeadlessLaunchOptions`):
`proxy` with `<-loopback>` emptied, `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE <proxy host>` (the browser resolves
no name itself), WebRTC `disable_non_proxied_udp`, `--disable-background-networking`. A page's own `fetch`,
`WebSocket`, WebRTC, a rebinding name or a raw socket from the container reaches nothing: the network refuses it.
Behaviour: the headless tier reads public hosts on ports 80 and 443 only, a `RESEARCH_DOMAIN_ALLOWLIST` private host
included; the built-in tiers keep the allowlist. Proof: `scripts/qa/headless-browser-isolation-proof.mjs`.

**Chromium is restarted before it fills its memory (2026-12-18, leak fix).** A catalogue probe run (about 275 sites in 70
minutes) took `research-browser` from 290 MiB to its 2 GiB cap: Chromium never hands memory back while it runs, a
Playwright client cannot restart a launched server (the server ignores its stop and kill), and nothing restarted it.
Now: (1) `HeadlessFetchAdapter` closes the context (so the page and every popup) in a `finally` on every path, with a
bound (`research.headless.closeTimeoutSeconds`; a stuck close marks the browser for a restart), closes any page the site
opens at once, and opens contexts with downloads and service workers off; (2) after `research.headless.recycleAfterPages`
pages, or when the Chromium process tree passes `research.headless.recycleRssMb` (asked every quarter of the page count), the
adapter lets pages in flight finish, holds new ones, disconnects and calls the browser container's control port; (3) the
container's `HeadlessBrowserSupervisor` (`browser-server.main.ts`) closes Chromium and launches a new one on port 3300, and
launches it again at once if it dies. Control port **3301**, internal only (`GET /rss`, `POST /recycle` with `{maxRssMb?}`),
reachable by research-service and the egress proxy on `research-browser-link`, never published, and unreachable from page
code (the browser sends loopback to the egress proxy, which refuses it). The container reads no settings, so research-service
owns the three numbers (defaults 40 pages, 1200 MB, 5 s). A restart takes about a second; a page that arrives meanwhile
waits for it. Memory is read from `/proc` (Linux); elsewhere the size trigger reads 0 and only the page count applies.

**Chromium is restarted before it fills its memory (2026-12-18, leak fix).** A catalogue probe run (about 275 sites in 70
minutes) took `research-browser` from 290 MiB to its 2 GiB cap: Chromium never hands memory back while it runs, a
Playwright client cannot restart a launched server (the server ignores its stop and kill), and nothing restarted it.
Now: (1) `HeadlessFetchAdapter` closes the context (and so the page and every popup) in a `finally` on every path with a
bound (`research.headless.closeTimeoutSeconds`; a stuck close marks the browser for a restart), closes any page the site
opens at once, and opens contexts with downloads and service workers off; (2) after `research.headless.recycleAfterPages`
pages, or when the Chromium process tree passes `research.headless.recycleRssMb` (asked every quarter of the page count), the
adapter lets pages in flight finish, holds new ones, disconnects and calls the browser container's control port; (3) the
container's `HeadlessBrowserSupervisor` (`browser-server.main.ts`) closes Chromium and launches a new one on port 3300,
and launches it again at once if it dies. Control port **3301**, internal only (`GET /rss`, `POST /recycle`
`{maxRssMb?}`), reachable by research-service and the egress proxy on `research-browser-link`, never published, and
unreachable from page code (the browser sends loopback to the egress proxy, which refuses it). The container reads no
settings, so research-service owns the three numbers (defaults 40 pages, 1200 MB, 5 s). A restart takes about a second;
a page that arrives meanwhile waits for it. Memory is read from `/proc` (Linux); elsewhere the size trigger reports 0 and
only the page count applies.

**Strategies that hand the URL to another client (2026-11-30).** The headless
browser and the Crawl4AI, FlareSolverr and Firecrawl sidecars used to check the
URL's text only. A name resolving inside the network was refused by the plain
tier, the escalation chain read that as an unknown error, and a later tier could
fetch it. All four now resolve and check the name before handing it over; the
sidecars check the final URL they report, and the headless adapter checks every
in-page request and every URL of the navigation's redirect chain. An operator
allowlisted host no longer keeps private access in the headless adapter
(2026-12-12: the browser container has no route to a private host). Those checks stay
as early refusals; the browser's network is what contains it. The three sidecars fetch from their own containers and
follow redirects themselves; their network is the containment (since
2026-12-10, ADR-121 amendment): no route out except `scraper-egress`, which
refuses every private address on every hop. Since 2026-12-12 each sidecar is on its own
internal network (`scraper-crawl4ai`, `scraper-flaresolverr`, `scraper-firecrawl`), so none reaches another.
Firecrawl's Redis, RabbitMQ and Postgres are on a separate network that only `firecrawl-api` joins (2026-12-11), so
neither the other sidecars nor research-service can reach them. TD-047 is closed (ADR-292).

**Sidecar address and reply (2026-12-03, ADR-245 amendment).** The address a page
URL and Crawl4AI's token are handed to is the constant in
`SIDECAR_DEFAULT_BASE_URL`: `resolveSidecarBaseUrl` accepts a configuration row's
`baseUrl` only when it has the same origin, so an administrator-written row can no
longer redirect the sidecar traffic (before, any http(s) host that was not a
metadata literal was used). The health probe uses the same function. The reply is
capped at 8 MiB and by the caller's deadline, a redirect from the sidecar is an
error, and the final URL it reports is judged again. These checks are early
refusals; the sidecar's rebinding window and redirect hops are closed by the
network (`scraper-egress`, ADR-121 amendment).

### Reporting refused URLs (ADR-233)

Only the **runtime crawl** reports `SSRF_REFUSED` to auth-service (`POST /research/crawl/runs`: the refused start URL, a
failed extract, or a crawl that read no page), because it is the one research route whose URL is the API caller's own.
`AbuseSignalReporter` (`common/services`) counts a URL only when `internalHostOf` says its host is internal by
syntax or resolves to a non-public address, so a 404 on a public page never counts. Nothing else reports:
`POST /research/fetch` is also called by chat's compare enricher with search-result URLs and by the coding agent with
model-chosen ones; `internal/research/runs` intents can hold URLs the planner wrote and the platform's own site;
`internal/research/fetch` is the model's `web_fetch`; `/research/runs` is admin-only. So a link a user pastes into
chat is refused here but **not yet counted** (the fix needs chat-service to say which URLs the user typed). If a client
starts calling the runtime crawl with model-chosen URLs, revisit this.

## Head metadata extraction

`extractHtml` (`common/utilities/html-extract.utility.ts`) reads, from the raw
HTML bytes of a fetched page and with no JavaScript execution: meta
description, meta robots directive, canonical URL (resolved against the
page's own final URL when relative), every `hreflang` alternate, Open Graph
properties, Twitter card properties, and parsed JSON-LD blocks (malformed
blocks are skipped, not fatal). Surfaced on `FetchResult.metadata`, `undefined`
for non-HTML responses.

Every field is best-effort against the markup actually fetched — see rule 13
in [rules/41](../../rules/41-web-evidence-truthfulness.md): a tag a browser
injects client-side is invisible here without a rendered-DOM fetch, which does
not exist yet. Absence in this data means "not in this markup," not "the live
page doesn't have it."

## SITE_CRAWL: multi-page crawl of one site

`ResearchWorkflowKind.SITE_CRAWL` (`SiteCrawlManager`,
`modules/research/managers/site-crawl.manager.ts`) fetches `robots.txt`,
resolves `sitemap.xml` (following a bounded nested-index chain via
`common/utilities/sitemap.utility.ts`'s `parseSitemapXml`), and fetches up to
`research.crawlDefaultMaxPages` (default 20, registry setting, see "Admin-tunable settings") same-origin pages, honoring
`common/utilities/robots-txt.utility.ts`'s `isPathAllowed` before every one.
When the sitemap yields fewer than `CRAWL_MIN_SITEMAP_URLS_BEFORE_LINK_FALLBACK`
(3) URLs, it supplements from the homepage's own links instead of crawling
blind. Full design and the tradeoffs accepted:
[ADR-092](../13-adr/adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md).

When the start URL is a GitHub repository (`github.com/<owner>/<repo>`),
candidate and followed links must remain under that repository path. Adjacent
repositories and GitHub marketing pages are out of scope. The ordinary crawl
page budget still applies, so this reads selected repository pages; it is not a
Git clone and cannot support a claim that every file was inspected.

Every network call — robots.txt, sitemap.xml, every page — goes through the
same `FetchService.fetchPage` every other workflow uses: no second fetch
path, so the SSRF guard, domain policy, cache and usage accounting apply
identically. `EvidenceItem.source` stays `'fetch'` for crawled pages (the
content genuinely reached the model, the same as a direct fetch); the
discovery method (`user`/`sitemap`/`link`) rides in `EvidenceItem.structured`
instead of adding a fourth `source` value every consumer would need to learn.

Reachable via `POST /research/execute` with `workflow: 'SITE_CRAWL'` directly,
and now also automatically from an ordinary chat message: chat-service's
`classifyResearchWorkflow` upgrades an already-enabled research mode to
`SITE_CRAWL` when the message contains a URL plus crawl-intent language
("crawl", "audit this website", "map the site"). No frontend toggle exposes
it as a distinct manual mode — it is reached only through that upgrade, on
top of the existing SEARCH/SEARCH_FETCH/SEARCH_EXTRACT toggle. See
[ADR-092](../13-adr/adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md)'s
amendments. Gzip-compressed sitemaps are not decompressed by `parseSitemapXml`
or by `FetchService`, so a gzipped sitemap silently falls back to the
homepage-link path.

**Feed discovery.** `extractHtml`'s metadata now includes `feedUrls` — RSS/
Atom links declared via `<link rel="alternate" type="application/{rss,atom}+xml">`
autodiscovery on the homepage. When present, the crawl fetches the first one,
parses it with `common/utilities/feed.utility.ts`'s `parseFeedXml` (RSS 2.0
and Atom, same hand-rolled tag-matching as the sitemap parser), and adds its
entries as crawl candidates. Checked unconditionally, not just when the
sitemap is thin — a sitemap can be complete but stale, while a feed is
usually a site's most recent content, a different signal rather than a
fallback for a missing one. A site with no autodiscovery tag is not probed
at conventional feed paths (`/feed`, `/rss.xml`, …) — only what the page
itself advertised is checked.

**Confidence-scored findings.** `SiteAuditManager` turns a completed crawl's
pages into `AuditFinding[]` — claims about the site, not pages handed to the
model. Four checks for v1: missing meta description, missing canonical, a
self-canonical mismatch, and duplicate titles across crawled pages. Each
finding carries a `FindingConfidence` (`common/enums/finding-confidence.enum.ts`)
and the exact evidence item ids it was computed from. Attached to
`EvidenceBundle.auditFindings`, computed from the bundle's own final,
deduped/truncated `items` so a finding can never cite an id that was trimmed
out. Full design: [ADR-092](../13-adr/adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md).

**Live progress.** `ExecuteResearchDto.correlationId` (optional, opaque —
research-service never interprets it) flows into `ResearchProgressPublisher`
(`modules/research/managers/research-progress-publisher.service.ts`), which
publishes a `ResearchCrawlProgressMessage` (`@claw/shared-types`) on
`RESEARCH_CRAWL_PROGRESS_CHANNEL` (`@claw/shared-constants`, a plain Redis
`PUBLISH`, not a RabbitMQ event — see ADR-092's amendment) at six
`SiteCrawlManager.crawl()` checkpoints: `started`, `robots`, `sitemap`,
`feed`, one `page` tick per fetched candidate, and `completed`. Page ticks
still stream to the live progress timeline but are not copied one by one into
the saved narrated work log; `crawl_done` carries the number actually read.
No caller (no
`correlationId`) means no publish at all — a v1-style direct
`POST /research/execute` call with no `correlationId` crawls exactly as
before. Fire-and-forget: a publish failure is logged and never affects the
crawl. chat-service is the only consumer today
(`ResearchProgressBridgeService`, see its own service guide).

## The fetch path: robots.txt, then the escalation chain (ADR-121)

Every live fetch — a user's URL, a search result, a crawled page — goes
through `FetchService.fetchPage`, which runs, in order: the operator domain
allow/blocklist, **robots.txt** (`RobotsPolicyService`), the page cache, and
`FetchStrategyOrchestratorService.fetchWithEscalation`. Still exactly one fetch
entry point (rule 41 §12). Full design and per-tool status:
[ADR-121](../13-adr/adr-121-pluggable-fetch-strategy-layer.md); how to add,
enable or prove a tier: [skills/add-a-fetch-strategy.md](../../skills/add-a-fetch-strategy.md).

**robots.txt (RFC 9309), except for a link the user typed.** A typed link
(`userLinkUrls` on `/internal/research/runs`, `FetchPurpose.USER_LINK`; in a
site crawl only the typed start page) is read whatever robots.txt says, under
the per-site limit: 10 reads of a host per 10 s across replicas (Redis), a wait
of up to 5 s, then 429 `FETCH_HOST_BUSY`
([ADR-121 addendum 5](../13-adr/adr-121-pluggable-fetch-strategy-layer.md)).
For every other fetch, rules for `ClawAI-ResearchBot` (or
`*`) decide, with `*`/`$` path patterns (`robotsRuleMatches`). A Disallow is a
403 `FETCH_ROBOTS_DISALLOWED` before any job row, usage charge or strategy.
4xx robots.txt = no rules; 5xx/unreachable = origin off limits (archive only).
A 401/403/503 robots.txt is retried through the TLS-impersonating client so a
WAF cannot hide the rules. `Crawl-delay` (≤ 10 s) sets the host interval.

**The chain** (`FetchStrategyConfig`, DB-level; tiers, lowest first): official
API (Wikipedia REST, GitHub README, arXiv, Crossref, Hacker News) → plain
`fetch` → `impit` Chrome TLS/HTTP2 impersonation → Patchright headless
Chromium → Crawl4AI / FlareSolverr / Firecrawl sidecars (compose profiles,
seeded disabled) → Jina Reader (public URLs only, one call per 3.5 s) →
Wayback (content starts "Archived copy, captured <date>", `archivedAt` set).
`classifyBlockSignal` reads each result; `isStrategyEligible` decides what may
still run — 401/451 stop, captcha/429/404/dead host go archive-only,
FlareSolverr only after a JS interstitial, and a short static page is served
as it is (a "shell" is decided by `isThinContent`, see below). ≤ 6 attempts, ≤ 60 s total,
one request per host per second. `HostStrategyMemory` puts a host's last
winning tier first (≤ 7 days; never the reader/archive).

**Every redirect hop is SSRF-checked before it is requested**
(`followRedirectsSafely`) for plain, impit, official API, archive and robots
fetches. Patchright: the route guard aborts unsafe in-page requests, and the
navigation's whole redirect chain is re-checked after load. Sidecars: target
checked before, final URL after, and each runs on its own isolated network
(`scraper-crawl4ai`, `scraper-flaresolverr`, `scraper-firecrawl`), which research-service joins and no ClawAI
database does (Firecrawl's own stores are on `firecrawl-data`, out of its reach).

**One extraction for every tier.** `extractPageContent` = `extractHtml`
(links, canonical/hreflang/OG/JSON-LD, feed autodiscovery) + Readability on
linkedom + Turndown → the article as Markdown, or the plain text when there is
no article. Then (2026-11-22): a **site adapter** from the one table
`SITE_ADAPTERS` (`constants/site-adapters.constants.ts`: `chatgpt-share`,
`youtube-watch`) wins when it matches the final URL and finds the page's own
structured data; otherwise, when the visible text is under 500 chars, the
**generic embedded-state extractor** (`extractEmbeddedStateText`: JSON-LD,
`__NEXT_DATA__`, `__NUXT_DATA__`, other JSON script blocks,
`window.__INITIAL_STATE__`-style JSON assignments, the React Router
turbo-stream) supplies the prose strings it ships. Both read only the HTML the
chain already fetched: no request, no script evaluation (strict `JSON.parse`),
identifier keys (ids, URLs, tokens) skipped. `FetchResult.extraction`
(`READABLE` | `PAGE_TEXT` | `EMBEDDED_STATE` | `SITE_ADAPTER`) and
`siteAdapter` record which one, and travel on `ToolFetchView` and
`EvidenceItem.fetch` (additive).

**Thin content is not a read page (2026-11-22).** Production bug: a ChatGPT
share link "read 1 page" and the model said the page needed JavaScript. Cause:
chatgpt.com answers a bot User-Agent with a 2.8 KB link-preview page (og: tags,
one `<a>`, no `<script>`), 39 chars of text; the old shell rule required
script markup, so `HTTP_PLAIN` served it as `NONE`. `isThinContent` now flags
a 2xx/3xx HTML result as `EMPTY_JS_SHELL` when its final extracted text is
(1) < 200 chars on script-driven markup, (2) < 200 chars on a social-card stub,
(3) a JS-wall sentence ("enable JavaScript") under 2 000 chars, or
(4) < 1 000 chars on 150 KB+ of script markup. The chain then escalates to a
rendering tier (headless / Crawl4AI / Firecrawl). If every tier stays thin, the
longest live text is returned labelled by `markThinResult`: a
`[Page content not readable]` notice in front (a sign-in variant when the text
asks to log in), `thinContent: true`, and evidence `fetch.thin: true`; a user
link also gets a warning. 3xx counts because a sidecar reports the first
response's status. example.com-style static pages are still served as they are.

**Boundaries (unchanged, restated).** Public content only. No credential,
cookie or session token is ever sent; adapters only parse HTML already fetched.
Login walls, paywalls and captchas are never defeated: 401/451 still stop the
chain, captchas still go archive-only, and a page that needs sign-in is
labelled as such, never presented as read. The SSRF guards run on every
fetch; a robots Disallow (e.g. reddit.com and x.com today) is a 403 before
anything is fetched, unless the user typed that link. No new identity: rendering uses the browser
tiers that already existed.

**Headless (ADR-094, now tier 30).** One shared Patchright Chromium, one
throwaway context per fetch, a desktop Chrome User-Agent (no "HeadlessChrome"),
image/media/font/stylesheet requests aborted. `RESEARCH_HEADLESS_RENDER_ENABLED`
stays the operator's hard kill switch for this tier; DB enablement cannot
override it. `renderedWithHeadlessBrowser: true` (and `toolsUsed`
`web_fetch:headless`) is set by the headless tier and the sidecars. Dockerfiles
run `npx patchright install --with-deps chromium` into
`PLAYWRIGHT_BROWSERS_PATH=/ms-playwright` (world-readable, launched as `nestjs`).

**Machine-readable fetches.** site-crawl reads robots.txt, sitemaps and feeds
with `FetchPurpose.MACHINE_READABLE` — only the plain and impit tiers may serve
those.

**Observability.** `fetch.attempt kind= outcome= signal= status=`, one
`fetch.served kind= tier= host= path=` per page (origin + path, never the
query), `fetch.failed … trail=[…]`, `fetch.refused reason=robots_disallow`;
`fetch_jobs.servedBy` / `archivedAt` per job. Admin: `GET/PATCH
/api/v1/research/fetch-strategies[/:kind]`.

**Sidecars.** `CLAW_SCRAPER_PROFILES=crawl4ai,flaresolverr,firecrawl` (any
subset, default none) decides which exist (`scripts/claw.sh` → compose
profiles in `docker-compose.{dev,prod}.services.yml`); then enable the tier
DB-level. No published ports, no nginx route.

**Crawl4AI needs `CRAWL4AI_API_TOKEN`.** From 0.9.2 the server binds
`0.0.0.0` and requires `Authorization: Bearer <token>` (every route but
`/health`) only when that variable is set; unset, it logs "generated an
ephemeral token for this loopback session", listens on the container's own
`127.0.0.1`, and research-service gets `ECONNREFUSED` while the container's
healthcheck stays green. The same value goes to the `crawl4ai` container
(explicit `environment:` entry — it has no `env_file`) and to research-service
(via `../.env`, read through `AppConfig.CRAWL4AI_API_TOKEN`).
`Crawl4AiFetchAdapter` sends the Bearer header; with no token its `supports()`
is false, so the orchestrator skips the tier and logs one warning per process
instead of failing every fetch. The token is never logged.

**Crawl4AI memory bounds (2026-12-18).** The sidecar runs with `mem_limit: 2g` and a read-only
`infra/crawl4ai/config.yml` that shortens the browser idle TTL, recycles the pooled browser every 30 pages and caps
concurrent pages at 8 (reason and numbers: `docs/08-runtime-devops/docker-guide.md`). Its `/crawl` body also sends `text_mode` and `memory_saving_mode` (a 512 MB V8 heap cap per renderer; a body may not set `extra_args`), and the container has no swap, so one heavy page fails that page instead of thrashing the host. A
`crawl4ai` container that is OOM-killed or recreated is retried by the normal fetch escalation.

**IPv4 first in crawl4ai (2026-12-25).** It failed every site that has both IPv4 and IPv6 addresses, because it pinned
the IPv6 one and nothing on its way out reaches IPv6. `infra/crawl4ai/gai.conf` now orders IPv4 first (details:
`docs/08-runtime-devops/docker-guide.md`). The other readers were not affected, so research lost this one tier only.

**A stopped helper is not a dead site (2026-12-22).** `ENOTFOUND`, `getaddrinfo` and `ECONNREFUSED` mean "dead page, archive
only" only when the strategy connects to the site itself (`STRATEGIES_CONNECTING_TO_ORIGIN`: official API, plain fetch, TLS
impersonation). From the headless browser, a sidecar, the reader or the archive the same words mean that helper is
unreachable, so they are an `UNKNOWN_ERROR` and the chain goes on. Before this, production had `FIRECRAWL` ranked at tier 10
while its container was stopped, and every site it touched was reported dead without a plain fetch. Keep `FIRECRAWL` at its
default tier 60: it is the slowest and heaviest reader. Its limits are in `docs/08-runtime-devops/docker-guide.md`. Ask it
for `rawHtml` only, never `markdown`: that converter froze its API for 17 minutes on one large sitemap.

## Nginx + Health + Env

- Nginx: `/api/v1/research/*` → `http://research-service:4016`.
- `claw-health-service` aggregator now checks the research-service `/api/v1/health` endpoint.
- `/api/v1/health` reports the scraping sidecars (ADR-121 addendum):
  `{ status: 'ok'|'degraded', service: 'research-service', services: { crawl4ai,
flaresolverr, firecrawl } }`, each `up`/`down`/`disabled`. Disabled rows are
  not probed; enabled ones get one 2 s GET (`/health`, `/`, `/`), cached 15 s
  (`SidecarHealthService`). A down sidecar = `degraded`, HTTP still 200.
  Contract spec: `modules/health/__tests__/research-health.service.spec.ts`.
- `services.researchBrowser` (`up`/`down`): a 2 s TCP connect to `research-browser:3300`, the same check that
  container's own healthcheck makes. Down reads `degraded`; health-service shows it as `research-browser`.
- All 7 Docker compose files (all-in-one dev, all-in-one prod, dev/prod split databases, dev/prod split services) register `pg-research` (port **5452**) and `research-service` (port **4016**).
- `.env.example`, `.env`, `scripts/install.sh`, `scripts/install.ps1` seed `PG_RESEARCH_*`, `RESEARCH_PORT`, `RESEARCH_DATABASE_URL`, `RESEARCH_SERVICE_URL`, `RESEARCH_HEADLESS_RENDER_ENABLED`, `CLAW_SCRAPER_PROFILES`, the two `FIRECRAWL_*` secrets and `CRAWL4AI_API_TOKEN` (ADR-121; generated, preserved across re-runs).
- `packages/shared-constants` exports `RESEARCH_SERVICE` and `RESEARCH_SERVICE_PORT`.

## A search that fails does not fail the run (2026-12-03, ADR-210 amendment)

A provider that times out is one `TIMEOUT` outcome with the fixed warning `Provider <name> did not answer in time and was
left out of this search.` When every provider failed, `POST /research/search` still answers `SEARCH_FAILED` (one call
per provider, never a second round). A research **run** keeps going when a page the user linked, an expansion query or a
platform API produced evidence: `warnings` gets one fixed line (`SEARCH_TIMED_OUT_WARNING` or `SEARCH_FAILED_WARNING`) and
the trace a `search` warning. It is `FAILED` only when the search failed and nothing else answered; a plan refusal ends
it at once. Spec: `research-search-provider-timeout.spec.ts` (a real `SearchExecutionService`, an adapter that never answers).

## What's next (phases 2-5)

Documented in `.claude/Integrations/search-orchestration__MASTER_PLAN.md`. Summary:

- **Phase 2** — `FetchAdapter`, `PageCache`, `EvidenceBundle` schema + builder.
- **Phase 3** — chat-service integration; router preserves the user-requested model while running helper tool chains first.
- **Phase 4** — frontend: `/research/providers`, `/research/runs`, `/research/runs/[id]`; tool-trace viewer in the chat bubble.
- **Phase 5** — scrape profiles, repo clone + analyze, workflow registry + presets, cross-workspace hybrid research, full QA + UAT pack.

## Known gaps in Phase 1

- No fetch layer yet — search returns URLs, not page content.
- No evidence bundle — chat-service cannot yet consume research output in prompt assembly.
- No frontend admin UI for providers; API is the only surface.
- `GENERIC_HTTP` provider kind: built since 2026-12-17, see "Custom search providers (GENERIC_HTTP)" below.

## Update 2026-09-19 — internal route, crawl budget, bare domains

- `POST /api/v1/internal/research/page-pictures` (`PagePicturesInternalController`, [ADR-359](../13-adr/adr-359-picture-cards-are-our-own-checked-copies.md)): `{urls}` (at most 50)
  -> `{pictures: [{url, pictureUrl}]}`, the picture each page names for itself (`page_cache.pictureUrl`, filled by
  `pagePictureUrl`). Cache only: it opens no page and spends no allowance. The operator's domain list applies to both addresses.
- `POST /api/v1/internal/research/page-pictures/allowed` (same guard and body): `{urls}` -> `{allowed: [url]}`, the
  addresses the domain lists allow. file-service follows a picture's redirects and knows no list, so chat-service asks
  here where a picture ended and drops it when the answer is no or does not come.
- `POST /api/v1/internal/research/runs` (`ResearchInternalController`):
  `@Public()` + `ServiceTokenGuard`, body = the run DTO plus `userId`. This is
  how chat-service runs research for ordinary users; the user route
  `/research/runs` stays `ADMIN_SYSTEM_VIEW`, and research-service does not
  enforce the plan, so the user route must not be widened. Not proxied by nginx.
- `maxPages` (≤ `CRAWL_MAX_PAGES_CEILING` = 40) and `searchQuery` on the run DTO.
  Crawl candidates are ranked by overlap with the intent before the budget is
  applied; the evidence cap rises to `maxPages` for a crawl.
- The crawl follows the homepage's final URL for its origin, so an
  `example.com` → `www.example.com` redirect keeps its sitemap pages; other
  hosts are still refused.
- `detectUrlsInText` now delegates to `@claw/shared-utilities` and accepts bare
  domains; `isFetchableUrl` is still the gate on what is returned.

## Update 2026-10-02 - runtime crawl for authenticated clients (ADR-150)

User-scoped, plan-gated crawl and single-page extract, for runtime clients such as the coding agent.
Module: `src/modules/runtime-crawl/`. Decision: [ADR-150](../13-adr/adr-150-runtime-crawl-for-authenticated-clients.md).
Threats: [runtime-crawl-threat-model.md](../03-architecture/runtime-crawl-threat-model.md).

| Method | Path                                    | Notes                                                                                                                                 |
| ------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/v1/research/crawl/runs`           | Body `{url, profile: crawl or extract, maxPages?, maxDepth?, intent?}`. 202. `crawl` returns RUNNING; `extract` returns `{run, page}` |
| GET    | `/api/v1/research/crawl/runs`           | The caller's runs, newest first (`?limit`, max 50)                                                                                    |
| GET    | `/api/v1/research/crawl/runs/:id`       | Run status, pages read, warnings, error code. Another user's id is 404                                                                |
| GET    | `/api/v1/research/crawl/runs/:id/pages` | `?after=<ordinal>&limit=<=25`; `nextAfter` is the cursor, `null` at the end                                                           |
| GET    | `/api/v1/research/runtime-crawl/config` | Admin only                                                                                                                            |
| PATCH  | `/api/v1/research/runtime-crawl/config` | Admin only. Partial update of the limits; `enabled: false` is the kill switch                                                         |

- Order: `RESEARCH_USE` permission, then the plan's `allowResearchMode`, then validation. 403
  `PLAN_FEATURE_DISABLED`, 503 `ENTITLEMENTS_UNAVAILABLE`.
- Errors a client switches on: 429 `RUNTIME_CRAWL_CONCURRENCY_EXCEEDED` / `_DAILY_RUNS_EXCEEDED` /
  `_DAILY_BUDGET_EXCEEDED`, 503 `RUNTIME_CRAWL_DISABLED`, 400 `UNSAFE_URL`. A finished run that failed carries
  `errorCode`: `FETCH_ROBOTS_DISALLOWED`, `DOMAIN_BLOCKED`, `RUNTIME_CRAWL_NO_PAGES_READ`, `RUNTIME_CRAWL_TIMEOUT`,
  `RUNTIME_CRAWL_INTERRUPTED`, `RUNTIME_CRAWL_FAILED`.
- Retention: `retentionDays` (default 7, `null` forever, `0` = 24 h floor) purged hourly by `RuntimeCrawlRetentionService`; never deletes a RUNNING run.
- Tables: `runtime_crawl_runs`, `runtime_crawl_pages` (cascade), `runtime_crawl_configs` (singleton `default`,
  defaults 50 pages, depth 2, 1 concurrent run, 200 pages and 20 runs per day, 16 000 chars and 50 links per page,
  300 s). Seeded idempotently on boot; no env var.
- Metering is the existing one: `FetchService` holds one `WEB_FETCH` unit per live page. No new price or feature key.
- `extract` returns title, bounded text and bounded http(s) links for ONE page. A `crawl` page carries title, text and
  discovery method (no links).

Try it (needs a plan with research, or an admin token):

```bash
TOKEN=<user access token>
RUN=$(curl -sk -X POST https://claw.local/api/v1/research/crawl/runs \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com","profile":"crawl","maxPages":10}' | jq -r '.run.id')
curl -sk -H "Authorization: Bearer $TOKEN" https://claw.local/api/v1/research/crawl/runs/$RUN
curl -sk -H "Authorization: Bearer $TOKEN" "https://claw.local/api/v1/research/crawl/runs/$RUN/pages?limit=5"
curl -sk -X POST https://claw.local/api/v1/research/crawl/runs -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"url":"https://example.com","profile":"extract"}'
```

## Update 2026-10-31 - fetches and crawls run in parallel batches (ADR-211)

Decision: [ADR-211](../13-adr/adr-211-research-fetches-and-crawls-in-parallel-batches.md).

- **Search hits and pasted URLs** go through `runFetchBatch` (`modules/research/utilities/fetch-batch.utility.ts`): grouped by host, a host serial, different hosts in parallel (6 at once), one 30 s wall-clock cap per phase. Top 8 hits (max 2 per host, distinct hosts first), up to 6 pasted URLs. Constants: `EVIDENCE_FETCH_*` in `common/constants/evidence.constants.ts`, `DIRECT_FETCH_MAX_URLS`.
- **Overlap.** The pasted-URL fetch runs together with the search call; hits are fetched as soon as search returns.
- **Per-URL status**, additive: `items[].fetchStatus`, `bundle.fetchReport[]`, `bundle.fetchSummary` (`wallMs` vs `sumMs`). Statuses: `OK`, `FAILED`, `TIMEOUT`, `BLOCKED_ROBOTS`, `BLOCKED_SSRF`. One bad URL never fails the batch; results are in search-rank order; duplicate pages (canonical URL or body) are dropped.
- **Context budget.** Fetched pages share 96 000 chars (best-ranked first, floor 1 500 each) in `buildEvidenceBundle`.
- **Crawl.** Up to 3 sites at once (`CRAWL_SITE_CONCURRENCY`); every crawl page fetch passes a process-wide `Semaphore` (`CRAWL_GLOBAL_WORKER_CAP = 12`), so sites x 8 workers is bounded. Robots + homepage and sitemap + feed are fetched together.
- **Log.** `research.fetch.batch origin= pages=host[STATUS start..end ms]` (hosts only) shows the overlap.
- **Unchanged:** `FetchService.fetchPage` is still the only fetch path (SSRF on every hop, robots, 2 MB cap, 60 s / 6 attempts per URL).

## Update 2026-11-28 - evidence store, thread memory, multi-query and rounds (ADR-224)

- New optional run fields: `threadId`, `queries`, `languages`, `depth`, `round`, `excludeUrls`. A request without any
  of them (threads-service) runs the old pipeline unchanged.
- `RESEARCH_DEPTH_BUDGETS`: total queries 1/2/4/6/10/14 and pages 8/8/8/12/16/20 for depth 0-5. Round 1's primary query
  runs on every provider (ADR-210); expansion queries and every query of rounds 2+ run on expansion providers only
  (`OLLAMA_WEB`, `SEARXNG`, or `publicConfig.expansion: true`); Google (`SERPAPI`) has its own budget, see ADR-228 below.
  Hits merge by reciprocal-rank fusion; identical page text is dropped by content hash.
- Redis search cache (10 min, engine requests only, complete answers only; a hit records no `WEB_SEARCH` unit) and the
  open-breaker mirror in Redis (`research:breaker:<id>`).
- Evidence store `research_sources` (one row per bundle item, written after the run, 30-day retention by default, raise-only up to 90 as `research.sourceRetentionDays`, swept hourly);
  `research_runs.threadId`. Thread memory: pages read in the thread within 24 h are not fetched again; up to 3
  matching earlier sources are offered again.
- `bundle.stats` = round, queriesRun, queries, languages, providersUsed, resultsFound, pagesRead, duplicatesRemoved,
  reusedFromThread, cachedSearches. Log: `research.run: queries= cached= results= pages= dupes= reused= round= depth= ms=`.

## Update 2026-11-28 - platform registry (ADR-225)

- Table `research_platforms` (migration `20261128100000_research_platforms`), 36 rows seeded create-if-missing at boot.
- Admin: `GET/POST /research/platforms`, `GET/PATCH/DELETE /research/platforms/:id`, `POST /research/platforms/:id/test`
  (answers `{slug, ok, resultCount, latencyMs, errorCode}`); admin role + `RESEARCH_PROVIDERS_MANAGE`.
- A run with `depth ≥ 2` and `platforms` (≤ 6 categories) also searches up to 6 official APIs and 4 `site:` searches;
  items gain `platform` / `platformCategory`, `bundle.stats.platforms` lists the ones that returned results.
- Official APIs go only to the fixed host allow-list, with the platform row's timeout; GitHub and Stack Overflow get a
  4-keyword query. Log: `research.platform slug= ok= count= ms= code=` (debug, never the query).
- Fixed on the old path too: a search hit whose page was read is no longer kept in place of that page.

## Update 2026-11-28 - Google in every research run (ADR-228)

- Google is asked in every search and read deeper than page 1, but only through the `SERPAPI` provider (`engine=google`):
  never google.com itself, never Gemini grounding (its results may not be cached, analysed or crawled from, so they stay
  out of the pipeline). The SerpApi adapter now sends `start` (10, 20, ...) for deeper pages and `hl` from
  `filters.language` (`^[a-z]{2,3}$`; `zh` goes as `zh-cn`, `he` as `iw`).
- Budget by depth (`RESEARCH_GOOGLE_BUDGETS`), depth 0-5: Google queries per run 1/1/2/3/4/6, result pages of the primary
  query 1/1/1/2/3/5; no depth = depth 0. Each query and page is one paid SerpApi search and one `WEB_SEARCH` unit; a
  cache hit records none. A round-1 run costs `queries + pages - 1` searches (1/1/2/4/6/10); a follow-up round costs 1.
- Round 1: the primary runs on every provider as before (SerpApi page 1 included), the best expansion queries (another
  script than the primary first, then the order given) run on the expansion providers plus Google, and the primary's
  pages 2..N run in parallel on Google alone. Round >= 2: Google answers the round's primary, one call. Other paid
  providers keep the cost rule: the round-1 primary only.
- Admin override on the SERPAPI provider's `publicConfig` (no env var): `googleMaxQueriesPerRun` (0-20, 0 = Google off for
  research runs) and `googleMaxPages` (1-10). From depth 3 a valid value replaces the table value; below it, it only caps.
  The provider create/update DTOs refuse out-of-range values; the run ignores them. Set it with
  `PATCH /research/search-providers/:id` (a PATCH replaces `publicConfig` whole: send the keys it already has too).
  `publicConfig.expansion` no longer applies to SERPAPI in research runs.
- **Other SerpApi engines (slice sp-serpapi-engine, 2026-12-17).** A SERPAPI row's `publicConfig` takes two optional keys:
  `engine` (default `google`) and `queryParam` (default: the engine's own name for it). Allowed engines and their query
  parameter, paging, country and language parameters and reply list live in `SERPAPI_ENGINES`
  (`common/constants/serpapi-engines.constants.ts`): `google`, `google_scholar` (`q`, `start`/`num` max 20, `hl`), `bing`
  (`q`, `first`, `cc`, no language), `yandex` (`text`, page `p` from 0, no country or language sent), `naver` (`query`, page
  from 1, list `web_results`), `baidu` (`q`, `pn`/`rn` max 50), `youtube` (`search_query`, `video_results`, no paging, `gl`/`hl`),
  `pinterest` (`q`, `pins`, no paging). An engine is sent only the parameters it documents (never Google's `num`, `hl`, `gl`,
  `start` unless it lists them); a page past page 1 of an engine with no paging returns nothing and makes no call. An unknown engine
  or a `queryParam` that is not a plain name (or is one the adapter owns) is refused on create/update
  (`assertSerpApiEngineConfig`, `CONFIG_INVALID`) and again at use. A row without the keys sends the same request as
  before (pinned by `serpapi.adapter.characterization.spec.ts`). Every engine call still goes through `onNetworkCall`, so the
  SerpApi usage count covers all engines. Answer box and related questions are Google only. The non-Google engines are proven
  only against SerpApi's documented reply shapes (the account had no searches left, no live call was made). Known gap: the
  Google budget and `findGoogleProvider` still pick by kind `SERPAPI`, not by engine.
- A page that fails is one bundle warning, a skipped or empty page is silent, and none fails the run. A URL on several
  pages counts once in the fusion. An open breaker skips Google like any provider.
- Log: `google: queries= pages= results= depth= round=` once per search run (counts only).

## Update 2026-11-29 - parsing fetched pages cannot stall the service

Fetched pages, feeds and sitemaps are attacker input, and this service has one thread. A page of
repeated `<` or unclosed `<meta` tags made extraction quadratic (minutes at the 2 MB fetch limit),
and a few thousand nested tags held the article reader for minutes before it crashed. All tag and
element reading is now forward-only (`html-scan.utility.ts`), the article reader skips pages that
are too deep or tag-heavy (they keep their plain text), and addresses over 8,192 characters are
dropped. In the running service, 2 MB hostile pages now take 8-95 ms. Compared on 11 real pages
(Wikipedia in English and Arabic, MDN, BBC, GitHub, arXiv, python.org, two news feeds, a 14,906-entry
sitemap), results are identical, except that a `data-…-href` attribute is no longer read as the link.

## Update 2026-11-29 - end tags, the search fallbacks and Brave's country

- **End tags as a browser reads them.** Every closer (`html-extract`, `scrape-patterns`, `feed`, `sitemap`,
  `official-api-xml` constants) now finds only where an end tag starts: `</name` followed by a space, tab, newline,
  `/` or `>`. `elementBlocks` ends the tag at the next `>` with indexOf, and no `>` after it means the element is
  unclosed. So `</script >`, `</script foo="bar">` and the XML `</loc >` close their element, as in a browser or an
  XML parser; before, `<p>a</p><script>x</script ><p>b</p>` read as "a x b", now "a b". A no-break space after the
  name still does not end it (browsers agree). The CodeQL `js/bad-tag-filter` alert on the old test oracle (it did
  not accept `</script >`) is gone: the oracles now accept such end tags. On the 12 saved real pages (Wikipedia, MDN,
  BBC, GitHub, arXiv, python.org, feeds, a sitemap) every result is unchanged.
- **The keyless search fallbacks are linear.** The DuckDuckGo HTML page is read by `duckDuckGoResults`
  (`modules/search/utilities/duckduckgo-html.utility.ts`); the single pattern it replaces was cubic (52 s for 64 KB of
  result links without a snippet). The Bing RSS items and fields are read by `lazySpans` (`common/utilities/lazy-span.utility.ts`;
  1.2 s for 200 KB of unclosed items before). Both read exactly what the patterns read: parity specs compare them on
  20,000 and 5,000 generated pages. The quirk that a result with no snippet takes the next result's snippet is kept.
- **Linear trims and dedupe keys.** `trimTrailing` replaces every `/\/+$/` and `/[.-]+$/u` (11 s on 200,000 characters):
  provider base URLs, `joinUrl`, keyword queries and both `canonicalUrlKey`s. The search `canonicalUrlKey` also drops
  tracking parameters in one pass (one delete per name re-wrote the query each time: 21 s for 20,000). Keys are
  identical: checked against the old function on 643 URL shapes.
- **Brave's country.** `filters.country` (two lower-case letters, `SERPAPI_COUNTRY_PATTERN`) is sent as Brave's
  `country` when it is in `BRAVE_SEARCH_COUNTRIES` (36 codes, the `country` enum of Brave's own MCP server, read
  2026-11-29; Greece and Egypt are not in it); any other value keeps `us`, so a country Brave does not serve cannot
  fail the search. `search_lang` stays `en`.

## Update 2026-11-30 - the plan research gate on the single-step user routes

`POST /research/search` and `POST /research/fetch` asked only for `RESEARCH_USE`, which every user holds. Web chat
also asks the plan (`allowResearchMode`), and the coding agent calls these two routes directly, so a plan with research
off could still search and read pages. Both now carry `ResearchAccessGuard`, the guard of the runtime crawl.

- Order: `RESEARCH_USE`, then the plan, then validation. 403 `PLAN_FEATURE_DISABLED`; 503
  `ENTITLEMENTS_UNAVAILABLE` when the plan cannot be read. A refused call writes no job, no run and no usage record.
- Admins pass. `internal/research/runs` and `internal/research/fetch` are unchanged (service token; the caller gates).
- chat-service calls the two user routes from its compare and lab research enricher with the user's token. Compare
  already asks the plan for every research mode. The lab gate skips `AUTO`, so an `AUTO` lab turn of a research-off
  plan now gets a 403 here and answers without the web, with a research warning.
- The `WEB_SEARCH` / `WEB_FETCH` allowance is a second, separate gate (next section).

Tests: `modules/runtime-crawl/__tests__/research-routes-plan-gate.spec.ts`.

## The web search and web fetch allowance (2026-11-30)

Until 2026-11-30 research-service called auth's `features/consume`, which answers 204 whether it counted the unit or
refused it, so a `LIMITED` or `DISABLED` plan rule stopped nothing. It now holds each unit before the work
(`internal/quota/features/reserve`) and settles it after (`features/settle`).

| Call                                                    | Unit          | Consumed when                                         |
| ------------------------------------------------------- | ------------- | ----------------------------------------------------- |
| One search provider network request                     | `WEB_SEARCH`  | That provider answered and the run reached the caller |
| One official platform API request                       | `WEB_SEARCH`  | That platform call answered                           |
| One live page read (`FetchService`, every caller)       | `WEB_FETCH`   | The page was fetched and stored                       |
| One page extraction (`SEARCH_FETCH_EXTRACT`)            | `WEB_EXTRACT` | The extractor returned text for the page              |
| Page cache hit, search cache hit, robots/domain refusal | none          |                                                       |

- **Failed work is given back (`RELEASE`)**: a provider error or timeout, every fetch tier failing, a failure while
  storing the page, a run that ends empty because of our own error.
- **Refusal**: 403 `PLAN_FEATURE_DISABLED`, the code the web already shows. A fetch job ends `FAILED`. A search is
  refused only when the plan stopped every provider that was asked; with some allowance left, that many providers
  run and the others are reported `SKIPPED` with `PLAN_FEATURE_DISABLED`. A platform call reports the same code.
  Inside a research run the refusal becomes a warning or a `FAILED` run with a plain sentence.
- A refusal never counts against a provider's circuit breaker, and gives a half-open probe back.
- **auth-service unreachable**: the work runs and nothing is settled (ADR-110). An auth answer that cannot be read is
  503 `ENTITLEMENTS_UNAVAILABLE`.
- **A plan with no rule** is uncapped (auth). Administrators and users without a plan are counted, never refused.
- **`WEB_EXTRACT`** (enforced since 2026-11-30): one unit per page, held before extraction. A refusal stops
  extraction for the rest of the run and is a run warning ("Extraction stopped: ..."); the run completes and the
  pages keep the text that was read. `web_extract` is named in `toolsUsed` only when extraction ran. Our extractor
  throwing or returning no text gives the unit back. Before this, `features/consume` refused to count a unit over the
  limit and research extracted anyway: with `LIMITED` 1 a month, two local runs extracted 6 pages. All seven seeded
  plans allow it without a limit; no migration is needed because auth treats a missing rule as uncapped. Spec:
  `modules/research/managers/__tests__/research-extract-allowance.manager.spec.ts`.
- A settlement that fails leaves the unit held until its period ends; it is logged at error level.
- A page that finishes after its batch deadline is consumed although the run did not use it.
- **Deploy auth-service first.** An older auth refuses a reserve for a plan that has no rule (for `WEB_EXTRACT`
  that means every plan made in the admin editor would silently lose extraction until auth is updated).

Code: `common/services/research-usage.service.ts`, `common/utilities/research-usage-lease.utility.ts`.
Test: `common/services/__tests__/research-allowance.enforcement.spec.ts`.

## Update 2026-12-01 - evidence validation, captions and the cross-site frontier (ADR-243)

[ADR-243](../13-adr/adr-243-research-validation-and-media.md) has the decisions and their limits.

**What a search run adds to its bundle** (all additive):

| Field                    | Content                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `validation`             | `sources[]` (class, score, reasons, `copyOf`), `clusters[]`, `claims[]` (status, explanation, quotes, `timestampSec`), `disagreements[]`, `timeline[]` |
| `items[].credibility`    | `{sourceClass, level}`                                                                                                                                 |
| `items[].syndicationOf`  | id of the item whose text this one copies (listed after the originals)                                                                                 |
| `items[].media`          | captions of the page's own video: language, caption host, timed segments                                                                               |
| `items[].discoveredFrom` | read page whose link led here (frontier)                                                                                                               |
| `stats.*`                | `independentSources`, `syndicatedCopies`, `claimsEvaluated`, `disagreements`                                                                           |
| `warnings`               | at most one copy line and two disagreement lines (hosts and figures only)                                                                              |

**Citation check:** `POST /api/v1/internal/research/citations/verify` with `Authorization: Service <token>` and
`{userId, runId, citations:[{url, quote?}]}` answers `{results:[{url, status}]}` where status is `VERIFIED`,
`URL_ONLY`, `QUOTE_NOT_FOUND` or `URL_NOT_IN_EVIDENCE`. Another user's run is 404.

**Operations:** migration `20261130130000_research_claims` (additive: three nullable columns, two tables). Logs:
`research.validate: sources= independent= claims= disagreements= ms=` and `research.validate_failed`; trace phases
`validate`, `frontier`, `media.captions`. Claims are swept with sources (`research.sourceRetentionDays`, 30 by default). Nothing else to configure; no env
var. Captions and the frontier follow the run's depth (captions from 2, frontier from 3), so lowering a plan's depth
(governance) turns them off too.

**Troubleshooting:** a "sources appear to report different figures" line that is wrong: read `validation.claims[]`
for the two quotes and add them as a test case before changing a rule. No captions on a video page: the trace
`media.captions` says why (robots refusal, no VTT/SRT track, YouTube is never asked).

## Research depth budgets, cost and provider health (ADR-248)

**Why:** deep research costs real money, so it is allowed only where it can be bounded, and an admin can see what it
cost. Decision: [ADR-248](../13-adr/adr-248-research-bounds-are-enforced-where-the-run-happens.md).

**What a run goes through** (`ResearchRunGovernorService`, wrapping `ResearchManager.run`):

| Step | Rule                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------ |
| 1    | No depth, depth 0-1 or a site crawl: no plan lookup, the run is only ledgered                          |
| 2    | Plan cap: the plan's `research_plan_limits` row, else `fallbackMaxDepth` (at most 3); admins have none |
| 3    | Level 5 off (default) turns 5 into 4 for everyone                                                      |
| 4    | Money budget spent this UTC month: level 1                                                             |
| 5    | Level 4-5: a monthly deep run left, and spent + held + upper estimate within the budget, else level 3  |
| 6    | Plan unreadable or ledger unwritable: at most level 3                                                  |

A lowered depth adds one bundle warning with the reason, and a log line
`research.cost run= requested= depth= limited= plan= searches= platforms= fetches= extracts= costMicroUsd=`.

**Seeded plan rows** (create-if-missing, an admin edit is never overwritten):

| Plan    | Deepest level | Deep runs a month | Money budget |
| ------- | ------------- | ----------------- | ------------ |
| free    | 2             | 0                 | none         |
| starter | 3             | 0                 | none         |
| plus    | 4             | 20                | none         |
| pro     | 4             | 40                | none         |
| team    | 5             | 60                | none         |
| scale   | 5             | 100               | none         |

The deepest levels follow the owner's plan decision (§8.4). The deep-run counts are starting values chosen with this
change; change them on `/research/governance`. A new plan slug has no row: it gets the fallback cap and no deep run.

**Tables:** `research_governance_config` (singleton `default`), `research_plan_limits`, `research_cost_entries`
(one row per run `run:<id>`, one per user per UTC day `direct:<userId>:<date>`; swept after 400 days).
Migration `20261130120000_research_governance` is additive.
`research_governance_config` columns of note: `level5Enabled`, `fallbackMaxDepth`, `mediaTranscriptionEnabled` (ADR-251), `platformContentEnabled` (default true; the admin switch of the platform-content module, toggled on `/research/governance` -> Depth levels; a missing or unreadable value reads as ON, logged once; migration `20261206100000_research_platform_content_switch`, additive), `levelBudgets`, `unitCosts`, `claimCheckDailyCapMicroUsd`.

**Admin page:** Research -> Research budgets (`/research/governance`): limits per plan (plans are picked from billing),
depth rows, level 5, unit prices, cost by user and by Thread, provider health. A chat thread is shown by its id; a
Threads generation job by its job reference.

**Operations**

- Deploy research-service before chat-service (chat now sends depth up to 5).
- No money figure appears until unit prices are set; counts are exact from the first run.
- Stop deep research at once: set every plan's deep runs to 0, or its deepest level to 3. No deploy; other replicas
  pick the change up within 30 s.
- `research.cost ledger not written`: the database refused the row; runs continue at level 3 or lower.
- `research.governance settings unreadable`: built-in depth rows apply and no plan can go deep.
- Provider failing: the health table shows the breaker and failure rate since start; the Grafana "ClawAI — Research"
  dashboard shows the history.

**Tests:** `modules/governance/__tests__/` (decision rules, governor over a fake ledger including parallel runs, the
admin routes through a real HTTP app, hooks inside the real run manager).

## Run time budget (chat waits 60 s)

A search-family run has one 52 s work deadline, because chat-service drops the whole run at 60 s. The per-step
limits and the rule for adding a new awaited call have one home:
[claw-research-service CLAUDE.md, "Run time budget"](../../apps/claw-research-service/CLAUDE.md#run-time-budget-chat-waits-60-s).

## Background ("deep") research jobs (ADR-253)

**Why:** 100 to 1,000 searches cannot fit the 52 s a research run has. Decision, caps, cost and what is not built:
[ADR-253](../13-adr/adr-253-very-large-research-is-a-bounded-background-job.md). Module `modules/deep-research/`.
**Off by default**; nothing runs until an admin switches it on and adds a plan row.

**Routes** (nginx `/api/v1/research`; the internal route is for chat-service only):

| Method     | Path                                      | Who                                                                                                                                     |
| ---------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| GET        | `/research/deep/eligibility`              | `RESEARCH_USE`; price, used, limit, queue length and running count                                                                      |
| POST       | `/research/deep/jobs`                     | `RESEARCH_USE`; 202; any plan, auth-service decides                                                                                     |
| POST       | `/internal/research/deep/jobs`            | `ServiceTokenGuard`; chat-service; key `chat:<userMessageId>`; 202                                                                      |
| POST       | `/internal/research/deep/jobs/:id/cancel` | `ServiceTokenGuard`; body `{userId}`; the user's cancel rules: another user's job 404, free before the first search, a repeat is safe   |
| GET        | `/research/deep/jobs[/:id]`               | owner; the list is paginated, see below (another user or a removed job = 404)                                                           |
| POST       | `/research/deep/jobs/:id/cancel`          | owner; a WRITING job can be cancelled too                                                                                               |
| POST       | `/research/deep/jobs/:id/top-up`          | owner; body `{pauseId, revision, addMicroUsd, expectedTotalMicroUsd}`; adds money to a job paused at its limit (dark)                   |
| POST       | `/research/deep/jobs/:id/finish`          | owner; body `{pauseId, revision}` for a paused job, else empty; the report from what was found (dark)                                   |
| DELETE     | `/research/deep/jobs/:id`                 | owner; finished jobs only (texts wiped, counters kept); 409 if active                                                                   |
| POST       | `/research/deep/jobs/:id/chat`            | owner; body `{threadId}`; 409 when there is no result                                                                                   |
| GET/PATCH  | `/research/deep/admin`                    | admin + `RESEARCH_PROVIDERS_MANAGE`; `availability` OFF/ADMINS/EVERYONE (wins over `enabled`) and `worker` `{alive,seenAt}` in the view |
| PUT/DELETE | `/research/deep/admin/plans/:slug`        | admin; the table keeps only the job-size bounds                                                                                         |

**The list** (`ResearchJobListRepository`, reusable by an admin table): `page`, `limit` (10, 25, 50 or 100 only), `sort`
(`createdAt`, `status`, `title`, `duration`, `sources`, `billing`, `origin`, `relevance`), `order`, `q` (200 characters), `status`,
`origin`, `billing`, `language`, `from`, `to`, `hasReport`. The answer is `{data, meta:{total,page,limit,totalPages}}`. It is
always the signed-in user's, removed jobs never appear, and a `userId` parameter is refused. A request with no query
string still gets the old plain array of the newest 20, so an old browser bundle keeps working. Search is the full-text
column `searchDocument` OR a part-of-a-word match OR trigram similarity (typos), all parameterised; sort keys map to fixed
SQL fragments. `GET /:id` adds `reportMarkdown`, `reportWordCount` and `sources` (type, language, ownership label only when
it has a source, how it was read, why it could not be opened). Measured on 50,000 made-up rows: 1.6 to 8 ms for a
search by one owner; an unscoped query was 189 ms, so the later admin table needs its own plan.

A refusal's `code` is `DEEP_RESEARCH_<reason>` (`SWITCHED_OFF`, `NOT_ON_PLAN`, `PLAN_UNREADABLE` 503,
`ALREADY_RUNNING`, `QUEUE_FULL`, `PLATFORM_DAILY_LIMIT`, `TOO_MANY_STARTS`, `NO_CREDIT_OR_LIMIT` 402,
`EMAIL_NOT_VERIFIED`, `ACCOUNT_TOO_NEW`, `PLATFORM_BUDGET`, `USER_BUDGET` 429). A start that needs the user to agree to a
price answers 409 `DEEP_RESEARCH_CONSENT_REQUIRED` with `priceMicroUsd`, `used` and `limit`; `confirmedPaid` is believed
only together with `confirmedPriceMicroUsd` equal to the price auth-service shows (checked before and after `admit`).
The retired `MONTHLY_JOBS_USED` and the code-level Free block are gone: the monthly count and the plan are auth-service's.

**Admission and settlement (ADR-307, slice dr-admission).** One `requestKey` is one job and one hold, under races and a
crash between the hold and the insert:

1. A repeat of a key returns the job it made (a key of another user is a 409, never their job).
2. Under the advisory lock a PENDING row is written (`stage ADMITTING`, `nextRunAt` far in the future, unique `requestKey`),
   so the daily start limit and the queue limit see it. Nothing is held yet.
   A burst can outwait the transaction timeout while starts queue for that lock. The transaction is rolled
   back and the start answers the same retryable 503 as step 4, never a 500; an activation that waited too long leaves its
   pending row for the sweep.
3. `admit` is asked of auth-service outside the lock (idempotent on user and key). YES: the row is activated with a
   conditional update (one winner). Consent needed or refused: the row is deleted, so a refused start never counts.
4. No answer from auth-service: the start fails 503 and the row stays. **Decision: the hold is released, never re-used.**
   While a row of that key is pending, auth-service is never asked again (a racing or retried start gets 503); the
   settlement loop RELEASES the hold after `research.deepAdmission.admissionStaleSeconds` (default 300) and deletes the
   row, and a release that is too early (409) is simply sent again. The retry after that starts afresh, so a paid start
   needs the user's consent again. A key whose job exists (finished or refunded) returns that job and never re-admits.
   `CONSUME` of a request auth-service does not know (404) is logged as an alert and not retried; `RELEASE` of an unknown
   request is success; a settle answer with `refundPending: true` keeps the RELEASE owed and it is sent again. The 503 code
   is `DEEP_RESEARCH_ADMISSION_UNAVAILABLE` (message key `research.deep.admission_unavailable`): the page text must say
   "try again shortly". Pressing Start again is a NEW request key; the old pending start is invisible to the user and
   released by the sweep within `admissionStaleSeconds`, after which the count shows it back.

`DeepJobEndManager.ended(jobId)` runs from every end path (finalize, cancel, the report write-back): it writes ONE
`audit.event` line (resource `deep_research_job`, event `finish`: status, stop reason, pages read, sources; ids and counters
only), counts the end for K3 (`deep_jobs_total`), then calls `DeepJobSettlementService.settle`. A late report calls it with
`first = false`: settled again (idempotent), never audited or counted twice. There is no `research.deep_job.finished` event any
more (2026-12-17): it had a publisher and no consumer. audit-service stores these lines since 2026-12-22 (`AuditEventConsumer`). **The count and the dollar go back unless the
owner got a REPORT.** Settlement is a pure function of the saved row: CONSUME when the job ended COMPLETED or
COMPLETED_PARTIAL with `reportMarkdown` set (a partial report counts, a list of sources does not) or was cancelled after
a search was ANSWERED (`searchCalls` or sources; a search charged and lost in a crash does not count); RELEASE for a
failed job, a job that found nothing, COMPLETED_PARTIAL without a report, and a cancel before the first answered search. Every sources-only outcome reaches this rule as a `FAILED` write-back (the report writer and a refused Compare or lab card, fixed 2026-12-18), never as markdown.
A second `ended` is a no-op once settled; before that it recomputes (a late report turns an owed RELEASE into CONSUME;
after a settled RELEASE a late report is not charged, auth-service refuses a CONSUME after a RELEASE). `settledAt` is
written only after auth-service answers. The retry round goes past a job auth-service refuses for itself (it is stamped in
`leaseUntil`, which an ended job does not use, so it moves behind the jobs not tried yet, and logged at error level
`settle keeps failing`) and stops only on an outage (network, timeout, 401/403/404/408/429/502/503/504). An "unknown
request" counts only with auth-service's own answer (404 with code `DEEP_RESEARCH_REQUEST_UNKNOWN`
any other 404 (an old build without the route) leaves the settlement owed. The gauge
`claw_research_deep_oldest_unsettled_age_seconds` (next to the other metrics) is the age of the oldest owed job. Jobs billed
EXEMPT or without a key owe nothing.

auth-service is called at `/api/v1/internal/deep-research/{admit,settle,allowance/:userId}` (its global prefix plus its controller; `deep-allowance-paths.spec.ts` compares them with auth's source). An admit answered 409 `DEEP_RESEARCH_REQUEST_RELEASED` means that id was released before: the start ends 503 with nothing held, and the next start has a new key. The 409 consent and 402 refusal carry exactly `priceMicroUsd`, `used`, `limit` (null = no cap) and `creditAvailableMicroUsd` on the body (the filter allow-list).

Queue places: one queue for every plan, first come, first served by the moment the job was accepted (`createdAt`, then
id; `DEEP_QUEUE_ORDER`), used by the worker's claim and by the place in line alike
([ADR-341](../13-adr/adr-341-deep-research-jobs-run-first-come-first-served-and-never-pay-for-each-others-wait.md)). A
plan buys no place; a start is refused `QUEUE_FULL` only at the queue cap (`maxQueuedJobs`). A job backing off is skipped
and keeps its age.

`stage` is shared with the planner (SEARCHING, GAPS, WRITING, DONE): admission owns only the two pending values
`ADMITTING` and `RELEASING`, and a job is admitted when its stage is anything else, so a replay of the key after the worker
started returns the job. The page start requires `model` (the report writer); chat-service sends `idempotencyKey`
(`chat:<userId>:<clientRequestId>`) in the body, which becomes the request key (else `chat:<userMessageId>`).

**The job's own budget.** The searches and page reads of a job run inside `runOnJobBudget(userId, ...)`; inside it
`ResearchUsageService.reserve` returns null for the owner, so the user's normal web-search and page-read allowance is
neither held nor used. Per-job caps, the platform daily cap, the monthly money cap and the kill switch still apply.

**One source of truth for a job's size (2026-12-17).** For each size one number per limit, all registry settings:
STANDARD 300 searches / 500 pages read (`research.deepDiscovery.standardMaxPages`) / 160 pages studied
(`research.deepNotes.pagesStandard`) / 30 minutes / $0.75; LARGE 600 / 1,500 / 300 / 90 minutes / $1.25; sources cited
`research.deepHandover.evidenceSources` 120 (40 to 300). The admission page keys `research.deepAdmission.standardMaxPages` and
`largeMaxPages` were removed (they disagreed with the discovery keys); admission reads the discovery ones. A job saves its caps
at the start (`effectiveCaps`: the lowest of the code ceiling, the size, the platform row, the plan row and the request) and
the worker enforces the LOWER of the saved cap and the size's number as it is NOW (`deepJobBoundsOf`), so an admin who lowers a
size stops running jobs at their next slice, and a job never reads more than the cap its own view shows (the view reads the same
bounds). The platform-wide `ResearchJobConfig` numbers (`maxQueriesPerJob`, `maxPagesPerJob`, `maxMinutesPerJob`) and new plan
rows default to the code ceilings (1,000 / 5,000 / 180): untouched they never clamp below a size. A config row nobody saved
(`updatedBy` null) is read as the ceilings; a value an admin saved is kept as saved (the migration changes column defaults
only). The time limit assumes one job at a time on the worker: 500 pages are about 13 waves of 40 pages at 6 in flight, and the
search pacing (2 s per search) is the other long part; these are estimates, not a measured run. A job at any limit (time,
pages, searches, money) still goes to NOTES and is handed over to the report writer as COMPLETED_PARTIAL.

**Settings** (registry, `research.deepAdmission.*`, rule 76): STANDARD and LARGE job-size bounds (queries,
minutes; pages are the discovery keys above), `startsPerUserPerDay` (20), `retentionDays` (90; only finished, settled jobs), `allowanceTimeoutMs`,
`settlementRetrySeconds`, `settlementBatch` (also the step size of the retention sweep), `admissionStaleSeconds`. A job is active while QUEUED, RUNNING or WRITING.

**How a job runs:** `DeepJobWorkerManager` ticks every 5 s, claims a due job under one advisory lock (platform
concurrency), then runs slices (`DeepJobSliceManager`): check bounds and plan, charge up to 5 queries, search them
paced, checkpoint, charge pages, fetch them, checkpoint. `DeepJobFinalizeManager` writes the bundle onto the job's
`ResearchRun` and its sources into the evidence store.

**Many jobs at once** (ADR-341): jobs in one worker share the search lane (`searchIntervalMs` between any two searches)
and the page gate (`research.deepWorker.fetchesTotal`). Waiting for them costs a job time, never results:

- A page still waiting for its turn when the page phase (`research.deepJob.pagesPhaseMs`) ends is not a failed read. It
  goes back to the unread pages, gives its place in the page cap back and is read by a later slice (log field
  `deferred=`). Only a page whose fetch had started can end `TIMEOUT`.
  The phase stops NEW fetches (first tries and retries); a fetch already running is left to finish, for at most one more
  phase length (`DEEP_PAGES_FINISH_FACTOR`), so a late turn is not a cut-off read. A wave can therefore last up to two
  phases.
- Time a search spent waiting behind OTHER jobs' searches is not counted in the job's `activeMs`.
- The per-process search lane means a second worker container doubles the rate sent to the search vendors. Raise it
  knowingly.

**Academic round, report and notice** ([ADR-281](../13-adr/adr-281-a-finished-deep-research-job-asks-academic-apis-writes-a-cited-report-and-tells-its-owner.md)):

- Once per job the enabled academic platform APIs (at most 5) are asked with the head of the topic. It counts as one
  query and each request is a metered platform call.
- **The one-call report was removed (2026-12-17).** A job no longer writes a report here; chat-service does, from the
  evidence this service hands over (below). Jobs that finished earlier still show their stored `report`.
- The owner gets `DEEP_RESEARCH_READY` or `DEEP_RESEARCH_FAILED` through auth-service (deploy auth first). Not for
  their own cancel.
- A job stopped at its accepted limit sends `DEEP_RESEARCH_NEEDS_ANSWER`, once per pause (also when the automatic second
  limit is refused). A pause the owner asked for sends nothing. Deploy auth before research: it must know the kind.

**Planner, notes, gaps and hand-over (ADR-307, slice dr-planner-notes, 2026-12-17):**

- **PLANNING.** Once per job, before the first search, the `RESEARCH_PLANNER` role model reads only the topic and focus
  and returns strict JSON (sub-questions, queries with language/country/source type, countries, report language). Code
  vets every query: length, no address, no operator it did not add, count caps, allowed languages and countries
  (`utilities/deep-plan-vetting.utility.ts`). Anything invalid, slow or failed falls back to the code-written queries.
  Rows of `research_catalog_sources` for the countries involved add `site:` queries (independent outlets first).
  A hit of a `site:` query is kept only when its title and snippet share two words with the query (an outlet with
  nothing on the subject returns anything, 2026-12-30). Only the address can make a source `OFFICIAL`; a planner's
  "official" query no longer labels a newspaper so. Titles and snippets are stored with HTML entities decoded
  (`common/utilities/html-entities.utility.ts`).
  The plan is kept in `research_jobs.researchPlan`: `queries` is the seam search reads (`plannedQueriesOf` /
  `withPlannerQueries`; language, country and source type per query), `reserve` holds queries kept for gap rounds. The
  planner never writes the search queue itself; an empty `queries` leaves the code-written queries alone.
- **NOTES.** A free relevance filter (no model) picks pages (`research.deepNotes.pagesStandard` / `pagesLarge`); the
  `RESEARCH_NOTES` role model writes one short note per page, several pages per call, page text fenced by random
  markers as hostile input. A page that addresses a model keeps no note and sends no text to the writer. Notes are
  stored on `research_job_sources.note`.
- **GAPS.** Sub-questions with weak evidence get a bounded number of vetted queries, at most
  `research.deepGaps.maxRounds` rounds. Skipped when the money cap is spent.
- Both roles are picked in admin (Smart Router, Assistant models) with the shared `ModelPicker`. A role with no rows is
  filled with the default models at every boot (the shared seeding). **Off switches:** `research.deepPlanner.enabled` (the
  planner and the gap-step planner call) and `research.deepNotes.enabled` (notes), both default on, read before any lookup
  or paid call; off means the code-written queries and plain sources. A step with no model skips, never fails. Every call is held on the research cost ledger first, booked after, and kept inside the
  job's money cap (`DeepModelCallService`). All numbers are registry settings (`deep-planner.settings.ts`).
- **Hand-over.** When notes are done the job goes to `WRITING`, `reportRequestedAt` is set, citation numbers are fixed in
  code (notes first, then read pages, then hits) and `research.deep_job.sources_ready` is published after the save. The
  sweep (inside the worker tick, every `sweepSeconds`) sends the message again every retry time while no report has come back, at
  most `research.deepHandover.publishMax` sends (a writer that took it and died is tried again; a repeat is harmless), and ends a job with no report inside
  `research.deepHandover.windowMinutes` as `COMPLETED_PARTIAL` with the source list and notes.
  **A writer that is still working is not cut off (2026-12-30).** The writer says so on
  `POST /api/v1/internal/research/deep/jobs/:id/writing` (`{userId}`), stored as `handover.lastProgressAt`. Past the
  window the job stays `WRITING` until the writer has been silent for `retryMinutes` x `publishMax`, or until
  `research.deepHandover.maxWindowMinutes` (180). A writer that was seen and is silent for `retryMinutes` is sent the
  message again, whatever the number of sends. When the job does end without a report, the writer is asked one last
  time, so a late report can still replace the source list.
  **A job with sources always shows a report.** An ended job with sources and no `reportMarkdown` gets one built by code
  when it is read (`deep-fallback-report.utility.ts`: notice, numbered sources, notes; 13 languages). It is never stored,
  so settlement still releases the job and a real report replaces it. Jobs that ended this way before the change show it
  too. The jobs list `hasReport` filter still means a written report.
  **`research.deepHandover.enabled` defaults to ON** (chat-service writes the report): switched off, a finished job ends `COMPLETED`
  with its sources and notes and no report, so it is released, not charged. Switch it off only if the writer breaks.
- **Internal routes** (`ServiceTokenGuard`, owner check, another user's job = 404): `GET /api/v1/internal/research/deep/jobs/:id/evidence?userId=`
  and `POST /api/v1/internal/research/deep/jobs/:id/report` (`{userId, outcome: WRITTEN|FAILED, markdown, provider, model, partial}`).
  The first `WRITTEN` wins and is the only thing that fills `reportMarkdown` (settlement reads it: a job that ended without one is released); a late one after the fallback replaces the source-list-only result once; citations of
  sources that do not exist are removed; `FAILED` ends the job partial at once. A job that ends calls
  `DeepJobEnder.ended` (bound to `DeepJobEndManager` by dr-admission).

**Tables:** `research_job_configs` (singleton), `research_job_plan_limits`, `research_jobs`, `research_job_sources`.
Migrations `20261201150000_research_background_jobs` and
`20261211090000_deep_research_report` are additive. The retention sweep **empties** a finished, settled job past its
report's own expiry date ([below](#update-2026-12-31---each-report-has-its-own-expiry-date)): its texts and `research_job_sources` go, the job is hidden, and
the row stays as the money record ([below](#update-2026-12-30---the-money-of-a-job-outlives-its-report)). The linked
`research_runs` row is not part of the sweep; the owner's own delete empties that one too.

**Pinned behaviour (2026-12-30).** Today's queue, lifetime, sweep and settlement rules are fixed by tests:

- Claim order: first come, first served by the time the job was accepted, whatever the plan (ADR-341;
  `research-job.repository` and `research-job.postgres` specs).
- Lifetime: `expiresAt` is admission plus `research.deepJob.jobTtlHours` (24), queue time included
  (`deep-admission`, `deep-job-run-limits` specs). A pause moves it by the time it took, on purpose; a pause nobody
  answers ends at its own deadline, so a paused job may end after the 24 hours (`deep-job-owner-pause.spec.ts`).
- Settlement: every status, included and paid alike, queued to finished, with the exact body auth-service receives
  (`deep-job-settlement.spec.ts`, tag `DR-102`).

**Database shape prepared for Deep research as a paid job (2026-12-17).** Migrations `20261217100000_research_enums` and
`20261217100100_deep_research_and_providers` are additive and change no behaviour: nothing reads or writes the new columns
until the slices that use them land.

- `research_jobs`: who started it (`origin`), `size`, `billing`, the key auth-service holds the count under (`requestKey`,
  unique), the report model and text, counters, `deletedAt` (texts wiped, counters kept), and `searchDocument`, a
  generated full-text column with trigram indexes on `topic` and `title`.
- `research_job_sources`: source type, how it was read, who owns the outlet and where that label comes from, language,
  country, result page and position, failure code, note and citation number.
- `search_providers`: `purpose` (search or platform read), `templateId`, `vendor`, `deepResearchOnly`, price of one call,
  `creditExhaustedAt`, `archivedAt`. Existing rows keep every value they have.
- New tables: `search_provider_templates` (ready set-ups, never a key), `research_catalog_sources`, `research_catalog_probes`.
- New enum values: job status `WRITING` and `COMPLETED_PARTIAL`, provider kind `ACTOR_RUN`.
- The generated column and the three GIN indexes exist only in SQL, in the baseline migration, as the contract cannot
  express them. Never let a planned migration drop them.

**Operations**

- Turn it on: Research -> Research budgets -> Background research: switch it on, add a plan with at least 1 job.
- **Kill switch:** the same switch. Running jobs stop at their next slice and keep what they found.
- Logs (ids and counts only): `research.deep started|claimed|pages|finished job=...`. `claimed ... resumes=1` means a
  dead worker's job was taken over. `research.deep search failed` names the provider's error.
- A job stuck `RUNNING` with no lease is waiting for providers (`waitingUntil` on the page); with a lease it is
  running. A lease left by a killed process runs out within 120 s.
- No expansion provider (Ollama Web or SearXNG) = every job ends `NO_SEARCH_PROVIDER`.
- Costs appear on the research cost report (`origin RUN`; a job with no chat is grouped as `deep:<jobId>`).

**Tests:** `modules/deep-research/__tests__/` (whole jobs through the real managers over a store with the same lease
rules: caps, crash and resume, takeover, cancel, lost lease, allowance, rate limit, money cap; admission, DTO, query
and bundle rules; the routes through a real HTTP app). The Prisma queries were checked live, not in unit tests.

## Update 2026-12-30 - evidence hygiene, language outcomes and follow-up rounds

- **One engine, one opinion.** A hit is scored once per page, query and engine of origin (`deep-job-origin.utility.ts`):
  Google bought from two vendors does not count twice. The origin is the row's engine, else its kind or address, else
  the row itself. Two different engines, or two queries, still add up.
- **Syndicated copies.** A read page whose text is at least `research.deepEvidence.copyOverlapPercent` (80) the text of a
  better source gets no citation number (`deep-copy-text.utility.ts`, a sampled word-run comparison, linear). 100 keeps
  only the identical-text rule. Search snippets that were never opened are not compared.
- **Per-language outcomes.** The job's plan state counts searches sent, answered and new pages per planned language. The
  evidence carries `coverage.languageOutcomes` (`USEFUL`, `NOTHING_FOUND`, `SEARCH_FAILED`, `NOT_SEARCHED`), and
  `coverage.languages` leaves out a language whose searches all failed or never ran. Code-written queries carry no
  language and are not counted.
- **Follow-up rounds at the query cap.** `research.deepGaps.heldBackSharePercent` (10) of a job's queries is kept for the
  gap rounds, never more than the rounds left could use, only for a job with sub-questions. The first pass stops that
  short, reads, notes and looks for weak sub-questions; with none weak the job ends and the held searches are not spent.
  The job's cap does not change.

## Update 2026-12-30 - storage for paused jobs, a charge ledger and query indexes

Storage only. **In this release only `pricePolicyVersion` is read, by the guards in the next section; nothing writes the new columns, table or states** (the web already knows how to show the states), so no job behaves differently.
They ship one release before the code that uses them, so an image that goes back one release still knows every value.

- `ResearchJobStatus` gains `PAUSED_BUDGET`, `EXTENDING`, `PAUSED_OWNER` and `WAITING_REMOTE`.
- `research_jobs` gains `heldMicroUsd`, `finalizationReserveMicroUsd`, `pricePolicyVersion` (NULL = the existing rules),
  `budgetChoice` (`ASK`, `FINISH`, `CONTINUE_TO_SECOND_LIMIT`), `secondMaxCostMicroUsd`, `pauseId`, `pauseRevision`,
  `pauseReason`, `pausedAt`, `decisionDeadlineAt`, `reportRetentionDays`, `reportExpiresAt` and `reportRevision`.
- New table `research_job_charges`: one row per `(jobId, operationId)` with the most that call may cost, its real cost,
  a status (`HELD`, `SETTLED`, `RELEASED`, `UNKNOWN`) and an optional `lineKey`. A job that has such rows cannot be deleted;
  account deletion removes them itself before the jobs.

**Query plans on 10,000 made-up jobs** (`research-job-query-plans.postgres.spec.ts`, run it on an empty throwaway database
with `DEEP_QUERY_PLAN_PG_URL`; `DEEP_QUERY_PLAN_PRINT=1` prints each plan):

| Query                                 | Before                   | After                                |
| ------------------------------------- | ------------------------ | ------------------------------------ |
| Sweep of unfinished starts            | read the whole table     | `research_jobs_stage_createdAt`      |
| Ended jobs still owed a settlement    | read the whole table     | `research_jobs_settledAt_finishedAt` |
| Age of the oldest owed settlement     | read the whole table     | `research_jobs_finishedAt`           |
| Retention sweep                       | read the whole table     | `research_jobs_finishedAt`           |
| Expiry dates (added 2026-12-31)       | not asked                | `research_jobs_reportExpiresAt`      |
| List, filters, search, paging, counts | already through an index | unchanged                            |

One walk remains: the claim's "paid, or Free that waited long enough" query reads the `createdAt` index from the oldest
job and throws away every ended one (about 9,900 rows at this size). It is not a full table read and it predates this
change. A partial index on the runnable states did not help: the client sends the state as a parameter, so PostgreSQL
cannot match the index's condition. Fixing it means changing the query.

Going back past these states: [runbook](../11-runbooks/runbook-deep-research-storage-rollback.md).

## Update 2026-12-31 - each report has its own expiry date

- **Days.** `reportRetentionDays` is copied from the admission answer at the start (only a job of the newer price rule
  gets one): the number set on the plan, else `auth.deepResearchRetentionDays<Plan>`; 0 = never deleted. NULL = the
  platform number `research.deepAdmission.retentionDays` (default 90, 7 to 365).
- **Date.** The sweep first dates finished jobs (`stampReportExpiry`): `finishedAt` plus those days, written once, in
  batches of `settlementBatch`, safe to restart and to run twice. The same step dates the jobs that finished before
  dates existed, with the number in force on the first sweep, so a later change of a plan or setting moves no date.
- **Reads.** `readableJob` hides an expired report on every owner read (open, both lists, use in chat, delete) at once,
  before any cleanup. Another account still gets the same 404.
- **Cleanup.** `emptyExpired` empties dated jobs past their date (and, not yet dated and without own days, past the old
  cutoff). An unsettled job waits; the money record stays.
- **Without a plan.** Reading needs `RESEARCH_USE` only. `GET /research/deep/eligibility` adds `hasHistory`, so the web
  keeps the menu entry for somebody who may start nothing but still has reports.
- **Shown.** A finished job carries `reportExpiresAt`, or `reportNeverExpires`; the detail page says which.
- **Not covered.** The copy of a report written into a chat message is not removed when the report expires, and nobody
  is told before an expiry.
- **Rollback.** An older image empties by `finishedAt` and today's platform number, whatever a job's own date says.
  Only jobs of the newer price rule, which is not switched on, have other days.

## Update 2026-12-30 - the money of a job outlives its report

Deleting a report, by its owner or by retention, never changes what the job owes and never removes a money row.

Both removals also wipe the linked `research_runs` row (question, evidence bundle, error). Retention skips a row another
removal already marked (the account erasure's mark decides deletion), and the sweep deletes gone accounts first. Plan,
thread and report writes are fenced to `deletedAt: null` (the plan also to `WRITING`), so no text returns to a
removed job.

| Who removes it      | `removal`   | What goes                                                                  | What stays                                                                       |
| ------------------- | ----------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| The owner           | `OWNER`     | Texts, languages, countries, chat links, sources, and the run's own bundle | Status, counters, cost, price, plan, request key, charges, that a report existed |
| The retention sweep | `RETENTION` | The same, without the run                                                  | The same                                                                         |
| Account deletion    | `ACCOUNT`   | The row, its sources and its charges                                       | Only an anonymous `research_cost_entries` row                                    |

- **The fact of a report is a price fact.** `settlementOf` charges a finished job only when it has a report, and deleting wiped it, so a
  job deleted before its settlement was given back. `reportMarkdown` now becomes the mark `[deleted]` whenever a report existed.
  A job without one keeps its empty value and is still given back.
- The admin refund figures read the same column, so a charged job no longer turns into a refund when its report is deleted.
- **The counts in `planState` are price facts too.** The newer price rules read the answered and failed searches and each
  option's units from it (`lineFactsOf`). A removal wiped the whole column, so a job deleted before its settlement was
  priced as if nothing had been counted. Removals now keep `moneyStateOf`: the numbers, no query and no language.
- An `ACCOUNT` row exists only for a job that still owes a settlement under a price rule this image does not run. The sweep
  deletes it once it is settled.
- `research_job_charges` points at its job with `ON DELETE RESTRICT`: no code, this release or an older one, can delete a job
  from under its charges.
- A late report cannot write its text back onto a deleted job.
- One rule, one place: `deep-job-removal.utility.ts`. A new text column on `research_jobs` is added to `REMOVED_JOB_TEXTS`.
- The kept rows have no end date yet, and each still holds the user id until the account is deleted.

Test: `deep-money-outlives-report.postgres.spec.ts` with `DEEP_PRICE_POLICY_PG_URL` (a throwaway database).

## Update 2026-12-30 - a job of a price rule this image does not run

`pricePolicyVersion` says which price rule a job follows; empty is the existing rules. This image runs version 1 only
(`DEEP_IMPLEMENTED_PRICE_POLICIES`), and nothing writes a higher number yet. A job with a higher number was started by a newer
image, and this one leaves it for that image. An image too old to know this is kept out by the
[deploy price floor](../PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again).

| What this image does with it                                                        | Result                                                                                       |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Claim, expired lease, abandoned start, settlement sweep, report hand-over and sweep | Row unchanged: no state, lease or try count. The next job this image runs is taken           |
| Settle by id                                                                        | Not told to auth-service, still owed                                                         |
| Report written back                                                                 | 503 `DEEP_RESEARCH_PRICE_POLICY_UNKNOWN`: the writer keeps the report and retries            |
| Owner cancels, in any unfinished state                                              | `cancelRequested` is saved; a newer image ends the job                                       |
| Owner deletes a finished one                                                        | Hidden and emptied; the fact that a report existed stays, because the price needs it         |
| Account deleted                                                                     | Sources and texts go, a running job is asked to stop, the bare row stays until it is settled |
| List and job page                                                                   | Shown, with the limits stored on the job                                                     |

- The test is one utility, `deep-price-policy.utility.ts`. Put `knownPricePolicy()` inside an `AND` list: job filters have their
  own `OR`, and SQL drops empty versions from a `NOT`.
- A hand-over of a job above version 1 goes out as `research.deep_job.priced_sources_ready`
  ([event map](../../context/event-flow-map.md)); auth-service gets the version with CONSUME only for such a job.
- Gauge `claw_research_deep_jobs_unknown_price_rule`, alert `ClawDeepResearchJobsWaitForNewerImage` (over 0 for 15 minutes).
- Tests on a real database: `deep-price-policy-fence.postgres.spec.ts` (with the previous release's own repository) and
  `deep-price-policy-newer.postgres.spec.ts`. Run them one file at a time with `DEEP_PRICE_POLICY_PG_URL` and
  `DEEP_PRICE_POLICY_PREVIOUS_SRC`; they empty the job tables, so throwaway databases only.

## Speech to text for linked media (ADR-251)

When a user's message holds a direct audio or video file link, a research run reads it with speech to text.
Decision and limits: [ADR-251](../13-adr/adr-251-research-transcribes-only-media-the-user-linked.md).

| Step     | What happens                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------- |
| Select   | link in `userMediaUrls` and in `intent`, with a media extension; one per run                             |
| Admit    | switch, plan `monthlyMediaMinutes`, $1 platform day, plan money budget; hold written under a lock        |
| Download | one `WEB_FETCH` unit; pinned GET; refused sites, domain policy, robots.txt, SSRF before every hop; 20 MB |
| Read     | file-service `transcribe-media`: length measured first, 10 min, $0.15, no new provider                   |
| Deliver  | one source with `[m:ss]` lines and `media.kind = "speech"`; claims quoted from it carry `timestampSec`   |
| Record   | `research_media_transcriptions` row; run ledger `mediaSeconds` and cost                                  |

- **Who pays:** the platform. The user is charged nothing.
- **Time:** a search run waits until 3 s before its 52 s deadline, a crawl up to 150 s. A late transcript gives a note
  and is kept one hour for that user.
- **Log lines:** `research.media done|refused|pending`, `research.media.download refused status=...`. Ids, codes and
  counts only; a download failure line can name the host.
- **Admin:** research budgets page (`/research/governance`): the switch and each plan's media minutes.
- **Env:** `FILE_SERVICE_URL` (root `.env`).
- **Scan refusals (ADR-262):** file-service scans the bytes before ffmpeg. `REJECTED` reads "the linked media was
  blocked by the safety check" (no signature, link or file name) and is remembered 10 minutes like any refusal;
  `SCANNER_UNAVAILABLE` reads "try again later" and is never cached, so the next ask reaches file-service again.
  Neither uses any of the user's minutes or spends money.

## Update 2026-12-03 - the runs list sends cut snippets

The admin runs page (`/research/runs`, frontend) polled `GET /api/v1/research/runs?limit=30` every 5 s and received
3.5 MB each time: up to 40 evidence items per run, each with a fetched page's snippet of about 6 KB.

- **List only.** `ResearchService.listRunsForList` maps each run through `toRunListView`
  (`research/utilities/research-run-list-view.utility.ts`): every `bundle.items[].snippet` longer than
  `RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS` (600, `research/constants/research-run-list.constants.ts`) is cut to that
  length with `…` inside it, and the item gets `snippetTruncated: true`. Items that fit are not touched and carry no
  flag. The function returns a copy; the database row is never changed.
- **Everything else is whole.** `GET /research/runs/:id` returns the stored run. `POST /research/runs` and
  `POST /internal/research/runs` (chat-service, thread-generation-service, live-service highlight and processing)
  return the bundle they always did. The only caller of the list is the frontend `researchRepository.listRuns`
  (searched across `apps/` and `packages/`; the coding agent does not call it).
- **No shared-types change.** The flag is optional and read only by the frontend type `ResearchEvidenceItem`.
- **Measured** (spec fixture 30 runs x 40 items x 6,000-char snippets): 7,693,131 bytes before, 1,244,331 after; the
  spec fails above 1.5 MB. Dev database, newest 30 runs (all users): bundles 1.37 MB, of which snippets 0.76 MB.
- **`structured` is not sent either.** The list leaves out `bundle.items[].structured`
  (`RESEARCH_RUN_LIST_OMITTED_ITEM_KEYS`, the SEARCH_FETCH_EXTRACT headings, paragraphs and tables): the runs page
  and its `EvidenceViewer` never read it, and no other caller uses the list. The detail route, the stored row and the
  `POST` answers keep it. No flag is added. Measured on the newest 30 dev runs: the list answer went from 736,595 to
  279,365 bytes (stored rows 1,416,526; 64 items carried `structured`).
- **Not cut:** the run's `trace` and `bundle.validation`.
- Frontend side: the same page polls only while a run is `RUNNING` (see `apps/claw-frontend/CLAUDE.md`).

## Update 2026-12-03 - fixed failure sentences, NUL-safe writes, Firecrawl v2

- **Failure text.** `bundle.warnings`, `ResearchRun.errorMessage`, `SearchRun.errorMessage`, `FetchJob.errorMessage`,
  runtime-crawl warnings and trace details no longer carry raw error text. They hold fixed, host-free sentences
  (`failure-sentence.constants.ts`), for example `Fetch failed for <url>: The server answered HTTP 404.` and
  `Provider Firecrawl failed: It could not be processed.` The raw reason is in the service log only.
- **NUL.** Every repository write of outside text removes NUL characters (`without-nul.utility.ts`).
- **Firecrawl.** `/v2/search` returns `data.web`; the adapter read `data` as a list and failed every search with
  `map is not a function`. Both shapes are read now; any other shape is a provider failure with a fixed sentence.
- **Old rows.** Rows stored before this change keep their text in the database; the API no longer returns it (next
  section).

## Update 2026-12-03 - provider replies, old rows and quota refusals

- **Every search provider's answer is shape-checked** (`search/schemas/provider-reply.schema.ts`,
  `search/utilities/provider-reply.utility.ts`): Tavily, Exa, SearXNG, Brave, SerpApi, Ollama web and Firecrawl. An
  answer that is not JSON or has no readable list is a provider failure, `<Name> search failed: the answer could not be
read`. A row without an `http(s)` address is skipped; a field of the wrong type is dropped (a missing title becomes
  the address). Brave without `web` and SerpApi without `organic_results` are still zero results. The Bing RSS and
  DuckDuckGo fallbacks are text parsers: their parsing is unchanged.
- **Replies are size-limited.** JSON, Bing RSS and DuckDuckGo pages are read through `readLimitedBody` up to
  `SEARCH_REPLY_MAX_BYTES` (8 MiB). Past it the download is cancelled and the answer is unreadable.
- **Runtime-crawl start refusal.** The `UNSAFE_URL` exception carries a fixed sentence, not the URL-safety text
  that names the host. The exception filter never sent `details` to the client.
- **Health checks.** `testConnection` stores and returns only fixed text: `HTTP <status>`, `<Name> requires apiKey` or
  a failure sentence. An older raw `validationError` is mapped when the provider is read (that list is readable with
  `RESEARCH_USE`). A passing test also clears the provider's breaker.
- **Old rows are made safe when read** (`common/utilities/stored-failure-text.utility.ts`): `GET /research/runs[/:id]`
  (`errorMessage`, `bundle.warnings`, `trace[].message`), `GET /research/search/runs[/:id]` and
  `GET /research/fetch/jobs[/:id]` (`errorMessage`). A raw reason becomes the fixed text that keeps the web app's
  sentence (`research-warning.constants.ts` order). The row is not rewritten. No migration. Runtime-crawl rows are not
  mapped: they are purged after 7 days. Chat messages that already copied a run are outside this service.
- **Quota refusals.** At the third consecutive failure, HTTP 402 opens the breaker for
  `SEARCH_BREAKER_QUOTA_COOLDOWN_MS` (15 minutes), not 30 s. HTTP 429 gets the 30 s first; a 429 on the retry opens it
  for 15 minutes. Redis holds `openedAt:cooldownMs` for a long one. It is the AUTO breaker only: a picked
  `providerId` (including SerpApi's deeper result pages) and the "all breakers open" case still call the provider.

## Platform content adapters

[ADR-275](../13-adr/adr-275-chat-reads-one-public-platform-page-as-text-through-adapters.md) · skill
[`add-a-platform-adapter.md`](../../skills/add-a-platform-adapter.md) · module `src/modules/platform-content/`.

- **What.** Chat reads ONE public post, video or page from about 60 platforms: title, author, date, caption or text,
  transcript where public, image alt notes, up to 20 public comments, provenance `live | archived | snippet`. Public only:
  no login, cookie, captcha solving, paywall bypass, proxy or PO token. Nothing is stored.
- **Route.** `POST /api/v1/internal/platform-content/read` (`PlatformContentInternalController`, service token, never
  routed by nginx). Outcomes `OK`, `BLOCKED`, `UNSUPPORTED`, `DISABLED`. The caller applies the plan gate.
- **Adapters.** `PlatformContentAdapter {id, hosts, capabilities, match, read}` in `adapters/*.adapters.ts`, registered in
  `adapters/index.ts` through five family files (`video-oembed`, `social-api`, `forum-dev`, `blog-feed`, `misc-public`);
  first match wins. `match` is pure; `read` fetches only through `ctx.fetchPublic`.
- **Fetch.** `PlatformContentFetchService` refuses a host outside the adapter's `hosts`, calls `platformApiGet` (https,
  SSRF pinning, 1 MiB, 2 redirects, host on `PLATFORM_API_FIXED_HOSTS`), then scans the body with file-service
  (`/internal/files/scan`) before any parser sees it. No verdict = `scan-refused`, final.
- **Block policy.** Reasons `login-wall`, `captcha`, `rate-limited`, `forbidden`, `js-only`, `not-found`,
  `unsupported`, `unavailable`, `scan-refused`. Then Wayback (`PlatformContentFallbackService.archived`), then a search
  snippet, else `BLOCKED` with the platform and reason. Timeout 15 s default (1 to 30 s); the live read gets 60% of it,
  so a platform that hangs still leaves time for the archived copy.
- **Switch.** `platformContentEnabled` (see the governance columns above). No per-adapter switch.
- **Transcripts** ([ADR-288](../13-adr/adr-288-platform-adapters-read-the-captions-a-platform-publishes.md)). Vimeo,
  Dailymotion, Rutube, Bluesky (video posts), Wikimedia Commons (video and audio), Internet Archive items and public
  Substack episodes return `transcript` from the captions the platform publishes (WebVTT or SRT, one track, scanned like
  every other body). `utilities/transcript.utility.ts` (`addTranscript`) is the one place: no captions leaves the record
  as it was, an unreadable file adds a warning, a scan refusal ends the read. A paid Substack post and a restricted
  archive.org item are never asked. YouTube captions come from live-service.
- **Probe 2026-12-06 (datacenter-like IP).** Clean: oEmbed hosts, Kick, Bilibili, Bluesky, Mastodon, Tumblr, Medium,
  Substack, dev.to, WordPress.com, Blogger, GitHub, GitLab, Stack Exchange, Hacker News, Lobsters, Wikipedia, Steam,
  Telegram, Discord, Apple Podcasts, Goodreads. Metadata only: Facebook, Instagram, Threads, LinkedIn, Twitch.
  Blocked, so they fall back: Reddit `.json`, Rumble, Quora, IMDb, Epic news, Hashnode.
- **Speed limit.** One read takes a turn from the per-site limit (ADR-121 addendum 5); a full site answers `BLOCKED` /
  `rate-limited`.
- **Deadline.** The search-snippet fallback gets only the time left of the read; a provider that hangs past it gives
  `BLOCKED`.
- **Known gaps.** No robots.txt check (the user pasted the link), no per-adapter kill switch.

## Account deletion (2026-12-12)

Auth publishes `user.deleted` when it hard-deletes a user, and again at +1h and +24h with the same `eventId` (`round` 1, 2).
research-service has one durable queue and one subscriber (`AccountDeletionConsumer` -> `AccountDeletionService.handle`).

| Treatment                 | Tables                                                                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Hard-deleted              | `research_claim_evidence`, `research_claims`, `research_sources`, `research_runs`, `research_job_sources`, `research_job_charges`, `research_jobs`, `runtime_crawl_pages`, `runtime_crawl_runs`, `search_runs`, `fetch_jobs`                                             |
| Emptied, then deleted     | `research_jobs` that still owe a settlement under a price rule this image does not run, and their charge rows: no text is left; a later round or the retention sweep deletes them once settled                                                                           |
| Kept, identifiers removed | `research_cost_entries`, `research_media_transcriptions`: userId becomes a random `deleted:<uuid>`; thread and job references null; a per-day `direct:` ledger key rewritten. They feed the platform's monthly money budget, plan allowances and the daily speech budget |
| Stamp cleared             | `updatedBy` on the five admin settings tables when it named the user                                                                                                                                                                                                     |
| Not the user's            | `page_cache`, providers, platforms, strategy memory, the shared search-result cache                                                                                                                                                                                      |

The speech transcript cache key (`research:media:v1:` + a hash of user id and URL) cannot be listed by user and expires within
one hour. Batches of 500, `id IN (...) AND userId`, children first; any failure or the 2,000-turn cap throws so RabbitMQ retries
(5, 10, 15 s, then dead letter) and the +1h and +24h rounds repeat it. A second run deletes nothing and succeeds.

## Update 2026-12-12 - a run's error is a code and a key, never stored text

`GET /research/runs`, `GET /research/runs/:id` and `POST /research/runs` all pass every run through `toSafeRunView`
(`utilities/research-run-safe-view.utility.ts`). The POST used to return the manager's run as it was; it now goes through
`ResearchService.runForUser`. A run with an `errorMessage` also carries, additively:

- `errorCode` (`ResearchRunErrorCode`: `PLAN_ALLOWANCE`, `PROVIDER_FAILED`, `HTTP_ERROR`, `HUMAN_CHECK`, `ADDRESS_NOT_ALLOWED`,
  `BLOCKED_BY_ROBOTS`, `TOO_LARGE`, `TIMEOUT`, `UNREACHABLE`, `SEARCH_FAILED`, `UNKNOWN`), read from the already-safe sentence
  by `researchRunErrorCodeOf` (`constants/research-run-error.constants.ts`), never from the stored text;
- `errorMessageKey` = `research.runError.<errorCode>`, the key a client translates.

`errorMessage` stays, as the fixed English sentence (old rows holding a driver or provider error are mapped to a fixed sentence,
as before); a run with no error has neither new field and keeps its identity. Test:
`controllers/__tests__/research-runs-stored-text.spec.ts`. Not done here: the web app still shows `errorMessage`; the
`research.runError.*` keys are not in its 13 locale files yet, so nothing reads the key until it is wired there.

## Admin-tunable settings (rule 76, ADR-295, ADR-300)

research-service is registered on the shared `@claw/shared-settings-nest` package ([ADR-300](../13-adr/adr-300-shared-tunable-settings-nest-module.md)):
`modules/tunable-settings/` holds only what is its own (the registry, the actor resolver, the exception factory and the wrapper module); the seeder,
repository, audit, metrics exporter and controller come from the package. Same design as
[payment](service-guide-payment.md#admin-tunable-settings-rule-76-adr-295-adr-297), same two tables, same wire contract.

**Keys** (each default is the old constant, pinned by `research.settings.spec.ts`):

| Key                             | Default | Bounds   | Unit  | Danger / fail mode / applies         | Replaces                                   |
| ------------------------------- | ------- | -------- | ----- | ------------------------------------ | ------------------------------------------ |
| `research.crawlDefaultMaxPages` | 20      | 1 to 100 | pages | caution, default, live               | `CRAWL_DEFAULT_MAX_PAGES`                  |
| `research.sourceRetentionDays`  | 30      | 30 to 90 | days  | **dangerous**, default, next cleanup | `RESEARCH_SOURCE_RETENTION_DAYS` and `_MS` |

- **Fetch retention keys** (group Retention, next cleanup): `research.pageCacheRetentionDays` 7 (1 to 90, days kept after a cached page expired),
  `research.fetchJobRetentionDays` 30 (7 to 90, dangerous: a swept record leaves the user's fetch history), `research.fetchRetentionIntervalMs` 3,600,000
  (60,000 to 86,400,000), `research.fetchRetentionBatchSize` 500 (50 to 5,000) and `research.fetchRetentionMaxRowsPerSweep` 20,000 (500 to 1,000,000, per table per
  run). `FetchRetentionService` runs in the api/all role only; nothing else in the schema references `page_cache` or `fetch_jobs`.
- **`crawlDefaultMaxPages`** is the size of a site crawl when the request named none (`SiteCrawlManager.crawl`, read at the start of each crawl, so a
  change is live). It does not touch a request that names its own size, nor the runtime crawl (which always passes its plan limit). The hard
  ceiling `CRAWL_MAX_PAGES_CEILING` (200) is not a setting: it stays a constant, `invariant(security)`, because it bounds outbound requests to other
  people's servers per crawl and per chat turn, and the DTOs and `SiteCrawlManager` both clamp to it. The key's own maximum (100) is half of it.
- **`sourceRetentionDays` is raise-only.** `ResearchSourceRetentionService.sweep` deletes `research_sources` and `research_claims` older than this many
  days at boot and hourly (a deletion cannot be undone), so the minimum IS the default: the registry refuses any value under 30, a stored value
  outside 30 to 90 is refused by the reader and the default is served, a `DELETE` of the key returns 30, and `sweep` also takes `Math.max(min, value)`
  so no reader answer can make it delete sooner than 30 days. Raising it keeps users' research data (sources carry the user id and the query) longer;
  90 days is the ceiling because anything longer is a privacy decision, not an admin edit. Account deletion still hard-deletes the user's sources
  at once, whatever this says. The 30-day clean-up of background-job sources (`research_job_sources`) and the 400-day cost ledger are separate numbers and
  unchanged. Specs: `research-evidence-store.service.spec.ts` ("retention is raise-only").

**Tables** (migration `20261212160000_tunable_settings`, additive, idempotent, no seeded rows): `tunable_settings` and the append-only
`tunable_setting_history`. The actor columns are opaque auth user ids with no foreign key; account erasure nulls them
(`AccountDeletionRepository.clearSettingStamps`) and keeps the history rows.

**Routes** (prefix `/api/v1/admin/research/tunable-settings`; nginx needs a `/api/v1/admin/research` location to this service, otherwise the generic
`/api/v1/admin` prefix sends it to auth-service): `GET` list and `GET :key/history` need `ADMIN_SYSTEM_VIEW`; `PUT :key` and `DELETE :key` need
`ADMIN_SETTINGS_MANAGE`, a reason and `expectedVersion`; the class is `@Roles(ADMIN)`. Out of bounds is a 400 with `min` and `max`, never clamped; a stale
version is a 409 with `currentVersion`. `GlobalExceptionFilter` copies only `min`, `max` and `currentVersion` from a `BusinessException`'s `details`
(`pickSettingsErrorDetails`). The admin page is the generic one at `/admin/settings/research`.

**Observability.** `ResearchMetricsService` gained `registerSection`; the package adds `claw_research_settings_*` to the existing
`GET /api/v1/metrics` (internal only). A section that throws is skipped and logged.

**Runbook.** A bad edit: `DELETE` the key (default returns, audited). Rollback of the release: an older image ignores the two tables, and because
retention can only be raised, no rollback or reset deletes more than the 30 days the service always deleted.

## Update 2026-12-16 - deeper research is admin-editable (owner decision "Aggressive")

The width of one research turn is now registry settings, not constants. Defaults raise it: results per provider 10 in every mode (was 8/8/6, extract
never below search), merged hits kept 16 (was cut to 8), pages read 12 (was 8), Google depth 1 reads 2 pages, Exa and Firecrawl answer up to 2 expansion
queries per run, Exa text and Firecrawl markdown can satisfy a page read without a fetch (long enough, not thin, domain policy and robots allow), and SerpAPI
`answer_box` and `related_questions` become evidence rows. Expected paid-call growth is up to about 3x per turn; each key can be turned down at
`/admin/settings/research`. Full key list with defaults and bounds: `apps/claw-research-service/CLAUDE.md`, section "Deeper research is a set of settings".
Vendor ceilings clamp every ask (Ollama web 10, SerpAPI 10, Brave 20, Tavily 20). The run deadline stays at most 53500 ms so chat's 60 s wait still holds.
Check the effect on a local or dev stack with `scripts/qa/research-depth-measure.mjs`. No migration: the boot seeder writes the new keys.

## Custom search providers (GENERIC_HTTP), 2026-12-17

A `SearchProvider` row of kind `GENERIC_HTTP` is a search API described by data. One adapter
(`search/adapters/generic-http.adapter.ts`) is driven only by the row's `publicConfig.mapping`; the key stays in the
encrypted column. No code change, no enum value, no migration is needed for a new vendor.

- **The mapping** (`search/schemas/generic-http-mapping.schema.ts`, strict zod, version 1): `request` (GET or POST, path, the
  query, count, country, language and freshness parameter names, a count cap, fixed extra parameters), `auth` (key in a
  HEADER with an optional scheme such as Bearer, in the QUERY, or NONE), `response` (a dotted path to the result list, empty
  for a bare list, and the field paths for title, url, snippet, date), `paging` (NONE, PAGE, OFFSET or PAGES_IN_ONE_CALL with
  `perPage`, `maxPages`, `firstPage`), optional `errors` (status lists for out of credit, rate limited, retryable; defaults 402,
  429, 502/503/504) and `health` (path and the smallest query). Unknown keys are refused; field paths are plain dotted
  property paths, never evaluated; `__proto__`, `prototype` and `constructor` are refused as keys, path segments and
  parameter names; request paths stay under the base URL.
- **Checked twice**: on create and update (`SearchProviderService.assertConfigAllowed` -> 400 `CONFIG_INVALID`), and again in
  the adapter on every call, so a row edited in the database is not trusted. A custom row also needs an https base URL on a
  public host with no login, query or fragment.
- **No key in the config**: on save, any value shaped like a credential (known key prefixes, JWT, bearer text, long random
  tokens) or any non-empty value under a property named like one (`api_key`, `token`, `secret`, `password`, `authorization`)
  is refused, for every provider kind, with a sentence that names the path and says the key belongs in the key field.
- **On the wire**: the shared pinned client (`pinnedFetch`, ADR-245): https only, the host resolved once and every answer
  checked, the connection made to a checked address, no redirect, no environment proxy. The reply is read through
  `readReplyBody` (8 MiB cap), must have a JSON content type, and each field is cut to a size (title 300, snippet 1,500,
  date 64 characters), stripped of control characters and read only through own properties. A result address must be a plain
  http(s) link without a login. The reply is hostile text: it is never an instruction and never a field of ours (no `raw`).
- **Paging**: PAGE and OFFSET call one page after another up to `maxPages`, stopping at a page with nothing new; a later page
  that fails keeps what was read and adds a warning, the first page failing fails the call. PAGES_IN_ONE_CALL sends one request
  naming how many pages. A provider that cannot go deeper (NONE, PAGES_IN_ONE_CALL) answers nothing, with no call, for a
  deeper-page search (`start` above 0). `onNetworkCall` runs before each request, so each page is one `WEB_SEARCH` unit.
  A PAGES_IN_ONE_CALL request is billed by the vendor per page, so it reports its pages (`billedPages`): that many units,
  gate tickets and calls of the vendor's day are taken before it is sent, all or none (2026-12-31).
- **Errors**: out of credit, rate limited and retryable statuses become a `GenericHttpSearchError` whose fixed message carries
  402, 429 or 503, which the search execution already acts on (`classifySearchError`, the breaker: 402 opens the long
  cool-down). One provider out of credit never fails a search: the others answer and the warning is a fixed sentence. The URL
  (which can hold a query-placed key), headers and the provider's reply are in no error, log line or answer.
- **Health check and test route**: `POST /research/search-providers/:id/test` runs the mapping's `health` request (or the search
  path for "ping") and reports healthy on a 2xx JSON reply, with a fixed sentence otherwise.
- **Proof the old kinds did not move**: `search-adapters-request-pin.spec.ts` pins the method, URL, headers and body of every
  coded adapter's search and health request.
- **A saved key follows its host**: on `PATCH` of any provider, changing the base URL's scheme, host or port while a key is stored and the request brings no `secretConfig` is refused with 400 `SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST`. A new key, or `secretConfig: {}` (which clears the key), allows it; another path on the same host is unaffected. Mapping request paths also refuse `%2e`, `%2f` and `%5c` in any case.
- **Not here yet**: templates, the Duplicate button and the kinds catalogue (later slices of the search-providers programme).

## Update 2026-12-17 - deep research jobs run in their own container (slice `dr-worker`)

- **Roles.** `RESEARCH_ROLE` = `api` | `worker` | `all` (`common/enums/research-role.enum.ts`). The production compose file runs the
  same image twice: `research-service` (`api`) and `research-worker` (`worker`, no port, 1 CPU, 2 GB, no extra swap). `api` never starts
  `DeepJobWorkerManager`; `worker` starts only it (plus the heartbeat file its health check reads); `all` is development and tests.
  Unset is `all` outside production; production refuses unset and `all` (`AppConfig`).
- **Loops by role.** The seeds (search providers, platforms, fetch strategies, governance), the stale runtime-crawl sweep, the retention
  sweeps and the `user.deleted` consumer start in `api` and `all` only, so the worker never repeats them (the stale-run sweep would
  otherwise fail a crawl the API is running). `common/utilities/research-role.utility.ts` holds the predicates.
- **Clean shutdown.** `enableShutdownHooks(['SIGTERM', 'SIGINT'])` is on in `app/research-api.bootstrap.ts` and
  `app/research-worker.bootstrap.ts`. Before this, `onModuleDestroy` was never called on a deploy, so a job stayed owned until its lease
  ran out. Now the worker gives every held job back at once. Proof: `app/__tests__/shutdown-signal.spec.ts` sends a real SIGTERM (Linux
  only; Windows cannot deliver it).
- **Limits are registry settings** (`research.deepWorker.*`, `modules/tunable-settings/settings/deep-worker.settings.ts`): jobs at once
  (1), fetches in flight per job (6) and in total (6, `DeepWorkerFetchGate`), share of a slice's pages that may try the headless
  browser (10 %, passed to `FetchService.fetchPage` as `excludeKinds`), a host-load pause (`loadPausePercent` 150 % of the host's cores (the load average is the whole host's, so it is divided by the host's cores, not by the worker container's CPU limit),
  `loadWaitMs`: no new claim, a job is given back to wait, never failed, same as memory), a download cap per job
  (`bandwidthKbPerSecPerJob` 4096, 0 = off; after a wave that came in faster the job waits the difference, at most a quarter of
  the lease), per-site politeness over all jobs (`perSiteConcurrency` 2 pages of one host at once, `perSiteDelayMs` 500 between
  starts; `DeepWorkerHostGate` delays a page, never drops it), a memory pause (1536 MB resident: no new claim, and a job is
  given back to wait `memoryWaitMs` instead of starting its next slice), tick (5 s), lease (120 s), sweep (1 h), back-off (30 s to 10 min).
  Each default equals the old constant. `DEEP_JOB_CONCURRENCY_CEILING` stays only as the admin screen's upper bound (invariant). The
  slice context carries one reading (`context.limits`) so a slice never sees two values of a key.
- **Does not change:** the Prisma schema, admission, the job pipeline, the per-row admin settings (`maxConcurrentJobs` still applies
  platform-wide; the lower of it and `jobsAtOnce` wins).
- Runbook: [runbook-research-worker](../11-runbooks/runbook-research-worker.md).

## Update 2026-12-30 - partial failures keep what was found

- **One broken engine row.** A row whose breaker state or charge cannot be read or written is logged and left out; the
  other rows' results are kept. The query fails only when every row breaks (`deep-job-engines-isolation.spec.ts`).
- **Copies are one source.** `citationNumbersOf` gives one citation number to pages with the same text hash, keeping the
  best copy (note, then read, then score), so a mirrored or syndicated text never looks like two sources agreeing.
  Only identical text is matched; a rewritten copy still counts separately.

## Update 2026-12-17 - the source catalogue

A per-country catalogue of public sites (about 3,600 domains seeded, one row per domain, label UNKNOWN, no verdict) lives
in `research_catalog_sources`; probe runs are `research_catalog_probes`. The seed is data in the service
(`modules/catalog/constants/catalog-seed-*.constants.ts`), inserted at boot by an idempotent seeder that never overwrites an
admin edit. Beyond DNS the domains are not verified; verdicts come from probes (admin "Probe now", or the probe tool's JSONL
through `scripts/qa/deep-research-catalog-import.mjs`). A domain that only failed from the probe tool's home connection is re-probed from the production host with the read-only `scripts/qa/deep-research-catalog/prod-host-probe.sh` (DNS at two services, robots, one home page) before anything is switched off; the 2026-12-18 pass kept 967 of 976 and switched off 9 (45 listed in all; `catalog-seed-countries-wave-4` brought every country to 10 or more domains). Readers use the existing `FetchService` (robots, SSRF, size cap) and
cover RSS/Atom discovery, WordPress REST, Discourse, news and plain sitemaps, JSON-LD, ActivityPub and AT Protocol, with a
safe XML gate. Other slices read it through `CatalogQueryService` or the internal routes (sources, candidates). Admin screen:
`/research/platforms`, section "Source catalogue" (paged table, filters, add, edit, switch off, probe now; 13 languages in
`lib/i18n/locales/research-catalog/`). Five registry settings: `research.catalog.*`. Detail: `apps/claw-research-service/CLAUDE.md`.

## Update 2026-12-17 - Deep research discovery and fair reading (plan items S05 and P7)

- **Every engine, a few pages.** `DeepJobEnginesManager` sends each query to every enabled `SEARCH` row a job may use
  (`SearchProviderRepository.findForDeepResearch()`: `deepResearchOnly` rows allowed, archived and out-of-credit rows not),
  `research.deepDiscovery.pagesPerQuery` result pages each (1 to 3). Depth comes from many query variants, not from paging one
  query. A page with nothing new ends that row's paging; a failure ends that row only; a rate limit backs off that row alone
  (`rateLimitBackoffMs`); an open breaker skips the row. Chat research never sees these rows (`findEnabled()` excludes
  `deepResearchOnly` and archived rows). Each stored link keeps result page, position, engine (`providerKind`), language, country.
- **Planner seam.** `job.researchPlan.queries` (query, language, country, source type) is read by `plannedQueriesOf`
  (zod, clamped, URLs dropped, deduped, at most 1000) and put at the FRONT of the queue by `withPlannerQueries`, with its meta in
  `planState.meta`. The code-written queries are the fallback and refill the queue.
- **News redirects.** news.google.com links are decoded (older ids, no request) or resolved through `FetchService`, before
  ranking. An unresolved link is dropped.
- **Fair selector** (`selectPages`, pure and deterministic): one ranked pool, then reserved shares (never-seen sites, page 2+),
  per-site cap, type and language share caps, wire-story copies count once. Settings: `maxPagesPerSite`,
  `maxSourceTypeSharePercent`, `maxLanguageSharePercent`, `deepRankSharePercent`, `newSiteSharePercent`, `extraCandidatePercent`.
- **Reading.** Only through `FetchService`, in waves of at most `readBatchSize`: charge first, read, record. Transient
  failures retry at most `readRetries` (cap 2) with back-off; a final failure is replaced by the next candidate of the same type
  (the extra 30%); robots refusals and domain blocks are never attempted and not counted as attempted. Each source row stores
  `readRoute` and `failureCode`. Only a 6000-character excerpt is kept; page text is hostile data, never an instruction.
- **Ledger and end.** Per job: `searchesAnswered`, `failedQueries` (failed result-page requests), `linksSeen`, `pagesAttempted`,
  `pagesRead`, `pagesReplaced`, `pagesBlocked`. `endStatusOf` gives COMPLETED, COMPLETED_PARTIAL (delivered with gaps) or FAILED
  (nothing collected). K1 (pages read / attempted), K2 (answered / sent) and K3 (job outcome) are service metrics only.
- **Bounds.** `standardMaxPages` 500 / `largeMaxPages` 1500 (hard ceiling 5000), `standardMaxCostMicroUsd` / `largeMaxCostMicroUsd`
  (the money cap saved on the job wins, a plan's or a bought budget's, ADR-311; the size number applies only to a job with none), `maxLinksPerJob` 3000 (ceiling 20000). A job at its money cap stops searching and keeps
  The page phase checks the money cap before every page (pages in flight counted, page price = fetch plus extract), so a job stops at its cap within one page of it; a page not opened for money is stored as blocked with code `MONEY_CAP` (ADR-311).
  reading what it found (drain). New stop reason `PAGE_CAP`.
- **Social round.** Once per job the topic goes to `DeepJobSocialSearchPort` (optional; the vendor-read module binds it) with the
  job id; results become `SOCIAL` links. No binding, or a failure, gives nothing and never stops the job.
- **Free discovery sources (2026-12-17).** Beside the engine rows, each slice of a job also asks four free public sources through
  `FreeDiscoveryService` (module `free-discovery`, called only by `DeepJobFreeSourcesManager`; chat never calls it): GDELT news search
  (the planner's language and country of each query become `sourcelang:`/`sourcecountry:`; one request per 5 seconds is the published limit),
  Marginalia small-web search (needs `MARGINALIA_API_KEY`; skipped quietly without one; free keys are non-commercial only, so a commercial
  key is needed), and the Common Crawl and Wayback CDX indexes (they list addresses, not text, so they are asked about the best sites
  already found, filtered by distinctive topic words in the address). Every reply is hostile input: exact https host list, DNS-pinned
  connection, no redirect, `maxReplyBytes` cap, zod schema, then vetted links (no login, no private host, deduplicated, text stripped)
  marked `FREE:<SOURCE>` (news = NEWS, small web = BLOG, the rest typed by host) so the fair selector, its new-site quota and the coverage
  note see them. Each source has an on/off `research.deepFree.*Enabled` setting and its own minimum gap; a failing, limited (429 sets
  that source aside for `rateLimitBackoffMs`), off or keyless source is skipped and never stops a job. Row 21j of
  `context/upload-entry-points.md`.
- **Redirects and robots.** `FetchService` now checks the landing host's robots.txt when a redirect ends on another origin
  (a user-supplied link keeps its exception); the page is neither stored nor served, the unit is released.

## Update 2026-12-17 - vendor reads for Deep research jobs (ACTOR_RUN and PLATFORM_READ rows)

Provider rows can now do two job-only things. Chat research can never reach either (three signs: `deepResearchOnly`, `purpose` not SEARCH, kind ACTOR_RUN; the repository, `assertEnabled` and the adapter each refuse).

- **ACTOR_RUN adapter** (`modules/search/adapters/actor-run.adapter.ts`, client `modules/vendor-read/clients/actor-run.client.ts`): start a run, poll with a bound, read the dataset, abort on failure or timeout. The key is only in the `Authorization` header. `{{query}}` and `{{limit}}` are whole-value placeholders filled as JSON values. Actor ids are allow-listed by shape. The money cap per run is sent to the vendor and checked again by us. A run needs `deepResearchJobId` in the adapter context.
- **The run's charge is read twice** (2026-12-30): a pay-per-event actor still shows 0, or only its start fee, at the moment a run ends; the vendor posts the charge 3 to 10 seconds later. The client waits `ACTOR_CHARGE_SETTLE_MS`, reads the run again and books the higher figure; a second read that fails books the run cap.
- **PLATFORM_READ rows** are one more step in the platform-content chain: own server first, then the vendor row, then archive, then snippet. Only a request with `deepResearchJobId` reaches it (the DTO is strict, chat cannot send it). New provenance `vendor`. NOT_FOUND and SCAN_REFUSED never go to a vendor.
- **Social search** (`SocialSearchService.search`): given query, languages and platforms, asks the enabled rows and returns ordinary results plus platform and author handle. The discovery step of a job calls it with its job id.
- **Money**: Redis atomic counters per job and per day (Facebook has its own pair). The step holds the cap before the call, gives back what was not used and settles to the vendor-reported cost. A cap reached means the step is skipped and the job continues. Unreadable Redis fails closed.
- **Settings** (`research.vendor*`, `vendor-read.settings.ts`): job and day caps (micro-USD), Facebook caps, results per platform, run timeout, poll interval, text size, and one switch per platform (all default off).
- **Public content only**: a key whose name looks like a cookie, session, token, password, login or private-profile option is refused on save, in any value and at any depth. The vendor gets only search words or a public link.
- **Replies are a new byte path**: size caps (4 MiB dataset, 256 KiB control bodies, 8 MiB mapped reply), per-field cleaning and cuts, http(s) links only, media links never fetched.
- **Templates**: 11 Serpent rows and 5 Apify rows (`modules/vendor-read/templates/platform-read-templates.ts`), seeded OFF. Serpent parameters and reply fields follow the 2026-12-13 paid trials (X profile takes `handle`, Reddit search items carry a `permalink` path only so the row has a fixed `urlPrefix`, a Reddit post is read with its community and post id taken from the link). Not recorded live: the Instagram post field names and the actors' author and date sub-fields. Press Test on each row before turning it on.
- **Deep research hand-over**: `DeepJobSocialAdapter` has the shape of the job's social port (`search({ jobId, query, languages })` returning results and `costMicroUsd`); it is bound to the port after dr-discovery lands. Every vendor call returns the cost it is booked at on every path (a failed or timed-out Apify run books the vendor-reported charge or the run cap; a mapped call that timed out books its flat price), the social search sums them, and the request may carry `budgetMicroUsd` (money left under the job cap) which the search stays within. Deep research writes the one ledger row from that total; vendor-read writes none. A paid link read in the platform-content chain returns its own `costMicroUsd` on the OK or BLOCKED answer (only when above 0, also when the paid call failed after a charge); the request may carry `deepResearchBudgetMicroUsd`, and a row that could pass it is not asked while the free readers still follow. The job adds that figure to the same ledger row; the Redis day and job counters move once per call.
- **Out of credit**: the row is switched off with `creditExhaustedAt` and an admin notice is logged.

## Update 2026-12-30 - partial failures keep what was found

- **One broken engine row.** A row whose breaker state or charge cannot be read or written is logged and left out; the
  other rows' results are kept. The query fails only when every row breaks (`deep-job-engines-isolation.spec.ts`).
- **Copies are one source.** `citationNumbersOf` gives one citation number to pages with the same text hash, keeping the
  best copy (note, then read, then score), so a mirrored or syndicated text never looks like two sources agreeing.
  Only identical text is matched; a rewritten copy still counts separately.

## Update 2026-12-17 - the source catalogue

A per-country catalogue of public sites (about 3,600 domains seeded, one row per domain, label UNKNOWN, no verdict) lives
in `research_catalog_sources`; probe runs are `research_catalog_probes`. The seed is data in the service
(`modules/catalog/constants/catalog-seed-*.constants.ts`), inserted at boot by an idempotent seeder that never overwrites an
admin edit. Beyond DNS the domains are not verified; verdicts come from probes (admin "Probe now", or the probe tool's JSONL
through `scripts/qa/deep-research-catalog-import.mjs`). A domain that only failed from the probe tool's home connection is re-probed from the production host with the read-only `scripts/qa/deep-research-catalog/prod-host-probe.sh` (DNS at two services, robots, one home page) before anything is switched off; the 2026-12-18 pass kept 967 of 976 and switched off 9 (45 listed in all; `catalog-seed-countries-wave-4` brought every country to 10 or more domains). Readers use the existing `FetchService` (robots, SSRF, size cap) and
cover RSS/Atom discovery, WordPress REST, Discourse, news and plain sitemaps, JSON-LD, ActivityPub and AT Protocol, with a
safe XML gate. Other slices read it through `CatalogQueryService` or the internal routes (sources, candidates). Admin screen:
`/research/platforms`, section "Source catalogue" (paged table, filters, add, edit, switch off, probe now; 13 languages in
`lib/i18n/locales/research-catalog/`). Five registry settings: `research.catalog.*`. Detail: `apps/claw-research-service/CLAUDE.md`.

## Update 2026-12-17 - Deep research admin dashboard (slice dr-dashboard)

**Routes** (admin only: `@Roles(ADMIN)` and `RESEARCH_PROVIDERS_MANAGE`, read only, next to `GET/PATCH research/deep/admin`):
`GET research/deep/admin/dashboard?days=1|7|14|30` (default 7) answers the overview: switch state, jobs today against the daily cap, month spend,
queue and the oldest wait, jobs by status and plan, partial and failed share, K1-K3, why pages failed (stored `failureCode` only), how pages were read
(`readRoute`), vendor spend today with its daily cap (no cap while the live counter is unreadable), spend in the window, refunds. `GET
research/deep/admin/jobs?page&limit=10|25|50|100&status&plan&from&to&q` is every user's jobs as metadata. A bad query is a 400; `q` is an exact job id or
user id and never question text.

**Privacy.** The list reads through one `select` (`adminJobSelect`): no `topic`, `questions`, `title`, `focus`, `report`, `reportMarkdown`, plan or source
text and no thread or message id ever reaches an admin reply (guard spec `deep-dashboard.spec.ts`). The plan is silent on admins reading another user's
question, so they cannot.

**Query cost.** Every aggregate is bounded by the `createdAt` index (window of at most 30 days) or the `status` index (the live queue); the list defaults to
the last 90 days unless a search or `from` is given, page 1000 at most. Measured on 50,000 made-up rows in a throwaway Postgres: first page 0.26 ms, status
filter 0.13 ms, plan and status filter at offset 500 3.0 ms, the 7-day count 7.7 ms, search by user id 0.29 ms, status-by-plan grouping 2.9 ms. No new index
is needed; if the table grows past a few million rows a `(status, createdAt)` index would help the status filter (the lead owns migrations).

**Vendor spend.** `VendorDaySpendPort` is answered by `DeepVendorLiveSpendService`: the live Redis day counter (`VendorSpendService.daySpent()`, the counter every vendor read is held against) with the real cap from `research.vendorDayCapMicroUsd`. When the counter cannot be read it falls back to the jobs' own ledger (`DeepVendorLedgerSpendService`) with no cap, so the dashboard shows a lower-confidence number and never a zero.

**Kill switch and daily cap** are not stored here: the screen shows them and links to the research budgets page, which edits `research_job_configs`.

**Gauges for alerts.** The research worker has no HTTP server, so its counters cannot be scraped. `DeepGaugesService` adds database-backed gauges
(`claw_research_deep_*`, `claw_research_search_providers_out_of_credit`, `claw_research_database_size_bytes`) to `GET /api/v1/metrics` of the API: it serves
the last snapshot and starts one read when the snapshot is older than 30 s. See `docs/08-runtime-devops/metrics-and-dashboards.md`.

Four of them count single jobs at the `research.deepAlerts.*` settings: stuck, overspent, delivered under the success line,
and refunded because of the platform ([alerts runbook](../11-runbooks/runbook-deep-research-alerts.md)).

## Update 2026-12-17 - Deep research discovery and fair reading (plan items S05 and P7)

- **Every engine, a few pages.** `DeepJobEnginesManager` sends each query to every enabled `SEARCH` row a job may use
  (`SearchProviderRepository.findForDeepResearch()`: `deepResearchOnly` rows allowed, archived and out-of-credit rows not),
  `research.deepDiscovery.pagesPerQuery` result pages each (1 to 3). Depth comes from many query variants, not from paging one
  query. A page with nothing new ends that row's paging; a failure ends that row only; a rate limit backs off that row alone
  (`rateLimitBackoffMs`); an open breaker skips the row. Chat research never sees these rows (`findEnabled()` excludes
  `deepResearchOnly` and archived rows). Each stored link keeps result page, position, engine (`providerKind`), language, country.
- **Planner seam.** `job.researchPlan.queries` (query, language, country, source type) is read by `plannedQueriesOf`
  (zod, clamped, URLs dropped, deduped, at most 1000) and put at the FRONT of the queue by `withPlannerQueries`, with its meta in
  `planState.meta`. The code-written queries are the fallback and refill the queue.
- **News redirects.** news.google.com links are decoded (older ids, no request) or resolved through `FetchService`, before
  ranking. An unresolved link is dropped.
- **Fair selector** (`selectPages`, pure and deterministic): one ranked pool, then reserved shares (never-seen sites, page 2+),
  per-site cap, type and language share caps, wire-story copies count once. Settings: `maxPagesPerSite`,
  `maxSourceTypeSharePercent`, `maxLanguageSharePercent`, `deepRankSharePercent`, `newSiteSharePercent`, `extraCandidatePercent`.
- **Reading.** Only through `FetchService`, in waves of at most `readBatchSize`: charge first, read, record. Transient
  failures retry at most `readRetries` (cap 2) with back-off; a final failure is replaced by the next candidate of the same type
  (the extra 30%); robots refusals and domain blocks are never attempted and not counted as attempted. Each source row stores
  `readRoute` and `failureCode`. Only a 6000-character excerpt is kept; page text is hostile data, never an instruction.
- **Ledger and end.** Per job: `searchesAnswered`, `failedQueries` (failed result-page requests), `linksSeen`, `pagesAttempted`,
  `pagesRead`, `pagesReplaced`, `pagesBlocked`. `endStatusOf` gives COMPLETED, COMPLETED_PARTIAL (delivered with gaps) or FAILED
  (nothing collected). K1 (pages read / attempted), K2 (answered / sent) and K3 (job outcome) are service metrics only.
- **Bounds.** `standardMaxPages` 500 / `largeMaxPages` 1500 (hard ceiling 5000), `standardMaxCostMicroUsd` / `largeMaxCostMicroUsd`
  (the money cap saved on the job wins, a plan's or a bought budget's, ADR-311; the size number applies only to a job with none), `maxLinksPerJob` 3000 (ceiling 20000). A job at its money cap stops searching and keeps
  reading what it found (drain). New stop reason `PAGE_CAP`.
- **Social round.** Once per job the topic goes to `DeepJobSocialSearchPort` (optional; the vendor-read module binds it) with the
  job id; results become `SOCIAL` links. No binding, or a failure, gives nothing and never stops the job.
- **Redirects and robots.** `FetchService` now checks the landing host's robots.txt when a redirect ends on another origin
  (a user-supplied link keeps its exception); the page is neither stored nor served, the unit is released.

## Update 2026-12-17 - vendor reads for Deep research jobs (ACTOR_RUN and PLATFORM_READ rows)

Provider rows can now do two job-only things. Chat research can never reach either (three signs: `deepResearchOnly`, `purpose` not SEARCH, kind ACTOR_RUN; the repository, `assertEnabled` and the adapter each refuse).

- **ACTOR_RUN adapter** (`modules/search/adapters/actor-run.adapter.ts`, client `modules/vendor-read/clients/actor-run.client.ts`): start a run, poll with a bound, read the dataset, abort on failure or timeout. The key is only in the `Authorization` header. `{{query}}` and `{{limit}}` are whole-value placeholders filled as JSON values. Actor ids are allow-listed by shape. The money cap per run is sent to the vendor and checked again by us. A run needs `deepResearchJobId` in the adapter context.
- **PLATFORM_READ rows** are one more step in the platform-content chain: own server first, then the vendor row, then archive, then snippet. Only a request with `deepResearchJobId` reaches it (the DTO is strict, chat cannot send it). New provenance `vendor`. NOT_FOUND and SCAN_REFUSED never go to a vendor.
- **Social search** (`SocialSearchService.search`): given query, languages and platforms, asks the enabled rows and returns ordinary results plus platform and author handle. The discovery step of a job calls it with its job id.
- **Money**: Redis atomic counters per job and per day (Facebook has its own pair). The step holds the cap before the call, gives back what was not used and settles to the vendor-reported cost. A cap reached means the step is skipped and the job continues. Unreadable Redis fails closed.
- **Settings** (`research.vendor*`, `vendor-read.settings.ts`): job and day caps (micro-USD), Facebook caps, results per platform, run timeout, poll interval, text size, and one switch per platform (all default off).
- **Public content only**: a key whose name looks like a cookie, session, token, password, login or private-profile option is refused on save, in any value and at any depth. The vendor gets only search words or a public link.
- **Replies are a new byte path**: size caps (4 MiB dataset, 256 KiB control bodies, 8 MiB mapped reply), per-field cleaning and cuts, http(s) links only, media links never fetched.
- **Templates**: 11 Serpent rows and 5 Apify rows (`modules/vendor-read/templates/platform-read-templates.ts`), seeded OFF. Serpent parameters and reply fields follow the 2026-12-13 paid trials (X profile takes `handle`, Reddit search items carry a `permalink` path only so the row has a fixed `urlPrefix`, a Reddit post is read with its community and post id taken from the link). Not recorded live: the Instagram post field names and the actors' author and date sub-fields. Press Test on each row before turning it on.
- **Deep research hand-over**: `DeepJobSocialAdapter` has the shape of the job's social port (`search({ jobId, query, languages })` returning results and `costMicroUsd`); it is bound to the port after dr-discovery lands. Every vendor call returns the cost it is booked at on every path (a failed or timed-out Apify run books the vendor-reported charge or the run cap; a mapped call that timed out books its flat price), the social search sums them, and the request may carry `budgetMicroUsd` (money left under the job cap) which the search stays within. Deep research writes the one ledger row from that total; vendor-read writes none. A paid link read in the platform-content chain returns its own `costMicroUsd` on the OK or BLOCKED answer (only when above 0, also when the paid call failed after a charge); the request may carry `deepResearchBudgetMicroUsd`, and a row that could pass it is not asked while the free readers still follow. The job adds that figure to the same ledger row; the Redis day and job counters move once per call.
- **Out of credit**: the row is switched off with `creditExhaustedAt` and an admin notice is logged.

## Update 2026-12-30 - partial failures keep what was found

- **One broken engine row.** A row whose breaker state or charge cannot be read or written is logged and left out; the
  other rows' results are kept. The query fails only when every row breaks (`deep-job-engines-isolation.spec.ts`).
- **Copies are one source.** `citationNumbersOf` gives one citation number to pages with the same text hash, keeping the
  best copy (note, then read, then score), so a mirrored or syndicated text never looks like two sources agreeing.
  Only identical text is matched; a rewritten copy still counts separately.

## Update 2026-12-17 - the source catalogue

A per-country catalogue of public sites (about 3,600 domains seeded, one row per domain, label UNKNOWN, no verdict) lives
in `research_catalog_sources`; probe runs are `research_catalog_probes`. The seed is data in the service
(`modules/catalog/constants/catalog-seed-*.constants.ts`), inserted at boot by an idempotent seeder that never overwrites an
admin edit. Beyond DNS the domains are not verified; verdicts come from probes (admin "Probe now", or the probe tool's JSONL
through `scripts/qa/deep-research-catalog-import.mjs`). A domain that only failed from the probe tool's home connection is re-probed from the production host with the read-only `scripts/qa/deep-research-catalog/prod-host-probe.sh` (DNS at two services, robots, one home page) before anything is switched off; the 2026-12-18 pass kept 967 of 976 and switched off 9 (45 listed in all; `catalog-seed-countries-wave-4` brought every country to 10 or more domains). Readers use the existing `FetchService` (robots, SSRF, size cap) and
cover RSS/Atom discovery, WordPress REST, Discourse, news and plain sitemaps, JSON-LD, ActivityPub and AT Protocol, with a
safe XML gate. Other slices read it through `CatalogQueryService` or the internal routes (sources, candidates). Admin screen:
`/research/platforms`, section "Source catalogue" (paged table, filters, add, edit, switch off, probe now; 13 languages in
`lib/i18n/locales/research-catalog/`). Five registry settings: `research.catalog.*`. Detail: `apps/claw-research-service/CLAUDE.md`.

## Update 2026-12-17 - Deep research discovery and fair reading (plan items S05 and P7)

- **Every engine, a few pages.** `DeepJobEnginesManager` sends each query to every enabled `SEARCH` row a job may use
  (`SearchProviderRepository.findForDeepResearch()`: `deepResearchOnly` rows allowed, archived and out-of-credit rows not),
  `research.deepDiscovery.pagesPerQuery` result pages each (1 to 3). Depth comes from many query variants, not from paging one
  query. A page with nothing new ends that row's paging; a failure ends that row only; a rate limit backs off that row alone
  (`rateLimitBackoffMs`); an open breaker skips the row. Chat research never sees these rows (`findEnabled()` excludes
  `deepResearchOnly` and archived rows). Each stored link keeps result page, position, engine (`providerKind`), language, country.
- **Planner seam.** `job.researchPlan.queries` (query, language, country, source type) is read by `plannedQueriesOf`
  (zod, clamped, URLs dropped, deduped, at most 1000) and put at the FRONT of the queue by `withPlannerQueries`, with its meta in
  `planState.meta`. The code-written queries are the fallback and refill the queue.
- **News redirects.** news.google.com links are decoded (older ids, no request) or resolved through `FetchService`, before
  ranking. An unresolved link is dropped.
- **Fair selector** (`selectPages`, pure and deterministic): one ranked pool, then reserved shares (never-seen sites, page 2+),
  per-site cap, type and language share caps, wire-story copies count once. Settings: `maxPagesPerSite`,
  `maxSourceTypeSharePercent`, `maxLanguageSharePercent`, `deepRankSharePercent`, `newSiteSharePercent`, `extraCandidatePercent`.
- **Reading.** Only through `FetchService`, in waves of at most `readBatchSize`: charge first, read, record. Transient
  failures retry at most `readRetries` (cap 2) with back-off; a final failure is replaced by the next candidate of the same type
  (the extra 30%); robots refusals and domain blocks are never attempted and not counted as attempted. Each source row stores
  `readRoute` and `failureCode`. Only a 6000-character excerpt is kept; page text is hostile data, never an instruction.
- **Ledger and end.** Per job: `searchesAnswered`, `failedQueries` (failed result-page requests), `linksSeen`, `pagesAttempted`,
  `pagesRead`, `pagesReplaced`, `pagesBlocked`. `endStatusOf` gives COMPLETED, COMPLETED_PARTIAL (delivered with gaps) or FAILED
  (nothing collected). K1 (pages read / attempted), K2 (answered / sent) and K3 (job outcome) are service metrics only.
- **Bounds.** `standardMaxPages` 500 / `largeMaxPages` 1500 (hard ceiling 5000), `standardMaxCostMicroUsd` / `largeMaxCostMicroUsd`
  (the money cap saved on the job wins, a plan's or a bought budget's, ADR-311; the size number applies only to a job with none), `maxLinksPerJob` 3000 (ceiling 20000). A job at its money cap stops searching and keeps
  reading what it found (drain). New stop reason `PAGE_CAP`.
- **Social round.** Once per job the topic goes to `DeepJobSocialSearchPort` (optional; the vendor-read module binds it) with the
  job id; results become `SOCIAL` links. No binding, or a failure, gives nothing and never stops the job.
- **Redirects and robots.** `FetchService` now checks the landing host's robots.txt when a redirect ends on another origin
  (a user-supplied link keeps its exception); the page is neither stored nor served, the unit is released.

## Update 2026-12-17 - vendor reads for Deep research jobs (ACTOR_RUN and PLATFORM_READ rows)

Provider rows can now do two job-only things. Chat research can never reach either (three signs: `deepResearchOnly`, `purpose` not SEARCH, kind ACTOR_RUN; the repository, `assertEnabled` and the adapter each refuse).

- **ACTOR_RUN adapter** (`modules/search/adapters/actor-run.adapter.ts`, client `modules/vendor-read/clients/actor-run.client.ts`): start a run, poll with a bound, read the dataset, abort on failure or timeout. The key is only in the `Authorization` header. `{{query}}` and `{{limit}}` are whole-value placeholders filled as JSON values. Actor ids are allow-listed by shape. The money cap per run is sent to the vendor and checked again by us. A run needs `deepResearchJobId` in the adapter context.
- **PLATFORM_READ rows** are one more step in the platform-content chain: own server first, then the vendor row, then archive, then snippet. Only a request with `deepResearchJobId` reaches it (the DTO is strict, chat cannot send it). New provenance `vendor`. NOT_FOUND and SCAN_REFUSED never go to a vendor.
- **Social search** (`SocialSearchService.search`): given query, languages and platforms, asks the enabled rows and returns ordinary results plus platform and author handle. The discovery step of a job calls it with its job id.
- **Money**: Redis atomic counters per job and per day (Facebook has its own pair). The step holds the cap before the call, gives back what was not used and settles to the vendor-reported cost. A cap reached means the step is skipped and the job continues. Unreadable Redis fails closed.
- **Settings** (`research.vendor*`, `vendor-read.settings.ts`): job and day caps (micro-USD), Facebook caps, results per platform, run timeout, poll interval, text size, and one switch per platform (all default off).
- **Public content only**: a key whose name looks like a cookie, session, token, password, login or private-profile option is refused on save, in any value and at any depth. The vendor gets only search words or a public link.
- **Replies are a new byte path**: size caps (4 MiB dataset, 256 KiB control bodies, 8 MiB mapped reply), per-field cleaning and cuts, http(s) links only, media links never fetched.
- **Templates**: 11 Serpent rows and 5 Apify rows (`modules/vendor-read/templates/platform-read-templates.ts`), seeded OFF. Serpent parameters and reply fields follow the 2026-12-13 paid trials (X profile takes `handle`, Reddit search items carry a `permalink` path only so the row has a fixed `urlPrefix`, a Reddit post is read with its community and post id taken from the link). Not recorded live: the Instagram post field names and the actors' author and date sub-fields. Press Test on each row before turning it on.
- **Deep research hand-over**: `DeepJobSocialAdapter` has the shape of the job's social port (`search({ jobId, query, languages })` returning results and `costMicroUsd`); it is bound to the port after dr-discovery lands. Every vendor call returns the cost it is booked at on every path (a failed or timed-out Apify run books the vendor-reported charge or the run cap; a mapped call that timed out books its flat price), the social search sums them, and the request may carry `budgetMicroUsd` (money left under the job cap) which the search stays within. Deep research writes the one ledger row from that total; vendor-read writes none. A paid link read in the platform-content chain returns its own `costMicroUsd` on the OK or BLOCKED answer (only when above 0, also when the paid call failed after a charge); the request may carry `deepResearchBudgetMicroUsd`, and a row that could pass it is not asked while the free readers still follow. The job adds that figure to the same ledger row; the Redis day and job counters move once per call.
- **Out of credit**: the row is switched off with `creditExhaustedAt` and an admin notice is logged.

## Update 2026-12-30 - partial failures keep what was found

- **One broken engine row.** A row whose breaker state or charge cannot be read or written is logged and left out; the
  other rows' results are kept. The query fails only when every row breaks (`deep-job-engines-isolation.spec.ts`).
- **Copies are one source.** `citationNumbersOf` gives one citation number to pages with the same text hash, keeping the
  best copy (note, then read, then score), so a mirrored or syndicated text never looks like two sources agreeing.
  Only identical text is matched; a rewritten copy still counts separately.

## Update 2026-12-17 - the source catalogue

A per-country catalogue of public sites (about 3,600 domains seeded, one row per domain, label UNKNOWN, no verdict) lives
in `research_catalog_sources`; probe runs are `research_catalog_probes`. The seed is data in the service
(`modules/catalog/constants/catalog-seed-*.constants.ts`), inserted at boot by an idempotent seeder that never overwrites an
admin edit. Beyond DNS the domains are not verified; verdicts come from probes (admin "Probe now", or the probe tool's JSONL
through `scripts/qa/deep-research-catalog-import.mjs`). A domain that only failed from the probe tool's home connection is re-probed from the production host with the read-only `scripts/qa/deep-research-catalog/prod-host-probe.sh` (DNS at two services, robots, one home page) before anything is switched off; the 2026-12-18 pass kept 967 of 976 and switched off 9 (45 listed in all; `catalog-seed-countries-wave-4` brought every country to 10 or more domains). Readers use the existing `FetchService` (robots, SSRF, size cap) and
cover RSS/Atom discovery, WordPress REST, Discourse, news and plain sitemaps, JSON-LD, ActivityPub and AT Protocol, with a
safe XML gate. Other slices read it through `CatalogQueryService` or the internal routes (sources, candidates). Admin screen:
`/research/platforms`, section "Source catalogue" (paged table, filters, add, edit, switch off, probe now; 13 languages in
`lib/i18n/locales/research-catalog/`). Five registry settings: `research.catalog.*`. Detail: `apps/claw-research-service/CLAUDE.md`.

## Update 2026-12-17 - platform links inside a Deep research job (slice `dr-platform-links`)

A job source that is a post, video, reel or thread of a supported platform is no longer read as a plain page. `DeepJobPagesManager` asks
`PlatformContentService.supports(url)` (no network) and then `read` with the job id and the money the job has left under its cap. Our own readers run first; a paid
read of the public link happens only inside that budget and the per-platform, per-job and per-day caps. The cost of every answer (OK or blocked after a charge) is booked
once per link into the job tally and its `vendorCostMicroUsd`. A link that cannot be read is one failed page; the source keeps the search snippet it already holds.
Plain pages are untouched (`FetchService`). No login, cookie or proxy is used. Platform text is size-capped and cleaned before it is kept.

## Update 2026-12-17 - admin Try and Test of a vendor row (slice `fin-try-button`)

`POST /research/search-providers/:id/try` (admin, optional body `{ sample }`, at most 300 characters) and `POST .../:id/test` now prove a paid vendor row the way a Deep research job would use it. Each kind of read has a safe public sample (a famous account, video, post or topic); an admin may type another in the Try panel, and it is checked like a job's input (400 when not allowed). A mapped row is read through the same code path as a job, under its own small cap (registry settings `research.vendorTryMaxChargeMicroUsd`, default 50000 micro-USD, and `research.vendorTryMaxItems`, default 3) that is counted in the daily vendor spend; an actor row can be Tried (the vendor is told the small cap) while its Test stays the free key check. The platform switch is not needed to Try, and chat research still cannot reach a vendor row. Answers are fixed sentences plus at most three excerpts.

Rows production already holds are fixed by a small corrections table applied after the seed (`search/seeds/search-provider-corrections.ts`): only a template-made row whose fields still equal the old seeded value exactly is changed (Serpent web timeout, Serpent News list path, Serpent Instagram post date). Edited rows and the old providers are never touched.

### Out of credit for every provider kind, and DataForSEO (2026-12-17)

Every kind now recognises its own vendor's out-of-credit answer (SerpAPI 429 "run out of searches", Brave 429 `QUOTA_LIMITED`, Tavily 432 and 433, Exa, Firecrawl and Ollama web 402, a mapped row's status or body code), marks the row, tells the admins once, and search falls to the next provider. A vendor read that finds its account empty does the same through the same service. A marked row comes back by itself: every `research.search.creditRecheckMinutes` (default 360 minutes, 0 = never) one test call checks it, and a healthy answer clears the mark; the clear-credit button still works at any time. The seeded set gains DataForSEO (POST with an array body, Basic auth, outcome in the task code) and the SerpAPI Pinterest engine; Serpent News reads `results.articles`. Apify TikTok and Apify Reddit were dropped after the 2026-12-13 trials (Apify TikTok refuses runs capped under 0.50 USD, the Reddit actor refused the input) and are not built: Serpent covers both.

## Update 2026-12-25 - SerpAPI daily cap (Free plan, 250 searches a month)

Registry setting `research.search.serpApiDailyCallCap` (default 8, 0 = never ask) is the most SerpAPI searches all replicas send in one UTC day, all SerpAPI rows together (Redis counter `research:serpapi:calls:<date>`). The call is taken before a row is asked; a cached answer takes none. Over the cap, or with the counter unreadable, the row is `SKIPPED` with `PROVIDER_DAILY_CAP_REACHED`, holds no unit, leaves its breaker alone, and the other providers answer (their merged answer is still cached). Connection tests and the out-of-credit recheck are not counted. On the Free plan keep only the Google row enabled, with `publicConfig` `googleMaxQueriesPerRun: 1` and `googleMaxPages: 1`.

## Update 2026-12-17 - Admins only switch and the hub (slice fin-admin-preview)

- `ResearchJobConfig` gains `adminPreview` and `workerSeenAt`; `ResearchJob` gains `startedByAdmin` (migration `20261218090000_deep_research_admin_preview`, additive).
  Off = both flags false, Admins only = `adminPreview` true with `enabled` false, Everyone = `enabled` true. An old reader that knows only `enabled` fails closed.
- `accessRefusalOf` allows a start when `enabled` or (`adminPreview` and the caller is an admin). chat-service has no check of its own: its internal route runs the same admission, so a non-admin is refused there too.
- Lowering the state stops running jobs of non-admins with `FEATURE_SWITCHED_OFF`; a job with `startedByAdmin` continues in Admins only.
- `PATCH /research/deep/admin` takes `availability` (wins over `enabled`; `enabled` alone maps to Everyone or Off). The view returns `availability` and `worker`
  (`workerSeenAt` is written by the worker every heartbeat; alive = seen within 6 heartbeats). `monthlyJobs` on a plan is optional and the stored value is kept when omitted.
- The dashboard `switches` carry `availability`. Eligibility returns `availability` to admins only.

API reference: the research routes are listed in the table above (`GET/PATCH /research/deep/admin`, `availability`, `worker`); the auth setting audit is in `docs/12-reference/api-reference-auth.md`.

## Update 2026-12-18 - keyword search on open social networks, the Lemmy reader and the oEmbed reader (slice `fin-social-search`)

What each route can and cannot do without a sign-in, measured from one PC on 2026-12-17 (fixtures in the `__tests__` folders):

- **Bluesky** `BLUESKY_SEARCH`: `app.bsky.feed.searchPosts` on `api.bsky.app` answers 200 with no sign-in. The documented public host
  `public.api.bsky.app` answers 403 to the same call, so it is not used for search. Bluesky may close this door; then the row fails and the job goes on.
- **Mastodon** `MASTODON_TAG`: free-text status search (`/api/v2/search`) returns no statuses without a token (documented by Mastodon; measured: an empty list).
  Only the public hashtag timeline is open, and only on instances that allow it (mastodon.social, mastodon.online and fosstodon.org answered; hachyderm.io,
  infosec.exchange and mstdn.social answered 422). A query becomes at most two hashtags (all keywords joined, then the first keyword), so a search for an
  idea nobody tagged finds nothing. Honest limit, not a bug.
- **Lemmy** `LEMMY_SEARCH`: `/api/v3/search?type_=Posts` is public on lemmy.world, lemmy.ml, programming.dev, feddit.org, sh.itjust.works, beehaw.org and lemmy.ca.
  lemm.ee answered 301. A post from another instance shows through the instance asked.
- **Instances are data.** Each Mastodon and Lemmy instance is one `research_platforms` row (the first domain is the instance), with its own `enabled` switch,
  `maxResults` and `timeoutMs`. The call may reach that one host only (`instanceHost` of `platformApiGet`: a bare public domain name, https, no port, every
  redirect hop on the same host, still behind the SSRF guard and DNS pin). An admin adds an instance by adding a row; no code change. The boot seeder inserts
  the new rows (`bluesky`, `mastodon-social`, `mastodon-online`, `fosstodon`, `lemmy-world`, `lemmy-ml`, `programming-dev`, `feddit-org`, `telegram`) when their slug
  is missing and never touches an existing row. The migration `20261218090000_platform_social_search_kinds` only adds three enum values.
- **Telegram** has no keyword search without an account (the Bot API needs one). A new `telegram` SITE_SEARCH row sends `site:t.me <query>` to the search engines, like
  every site row, and the page reader of the chat link reader reads the `t.me/<channel>/<id>` links that come back. The `t.me` domain is already in the
  source catalogue; one catalogue row cannot name single channels (a row is a domain). Searching inside one channel (`t.me/s/<channel>?q=`) is public but not built.
- **Lemmy post reader** (`social-lemmy.adapters.ts`): `https://<named instance>/post/<id>` becomes a record (title, body, community, link, counts, top 20 comments)
  through `/api/v3/post` and `/api/v3/comment/list`. Removed and deleted posts and comments are dropped. Seven instances are named (`social-lemmy.constants.ts`).
- **oEmbed reader** (`catalog/utilities/oembed-items.utility.ts`, protocol `OEMBED`): the seventh protocol. When a source's home page advertises an oEmbed
  endpoint and no cheaper reader worked, the endpoint is fetched through the same fetch chain (robots, SSRF, size cap) only if it is on the source's own site. JSON or
  XML, version 1.0, one of the four spec types; title, author, provider and the words of the `html` snippet are kept (scripts, styles, frames, objects dropped with
  their content, the rest of the markup stripped). The `html`, `url` and thumbnail addresses are never kept. One item, one attempt of the read budget.
- **Jobs only.** The new rows (the three API kinds, and the `telegram` site row) are job-only: `PlatformSearchService.loadEnabled`, the registry read of a chat research
  run, leaves them out (`isJobOnlyPlatform`), so deploying them changes nothing for chat; a job reads the repository directly. An admin's own Mastodon or Lemmy row is job-only too.
- **In a job.** The one academic round (`DeepJobSliceManager.charge`) now asks the academic rows plus `openSocialPlatformsOf` (at most 4 open-social rows, one of each network first),
  inside the same affordability gate, the same lease and metering, and a round that fails gives nothing and never stops the job. Hits are typed FORUM (Lemmy) or SOCIAL
  (Bluesky, Mastodon) so the fair selection counts them there, not as academic.
- **Linear tag stripping.** `fragmentToText` (post and comment text of every social reader) now strips tags in one pass (`html-fragment.util.ts`); a 400 KB run of `<` took 2.8 s before.
- The admin screen's API-kind list (`apps/claw-frontend/src/enums/research-platform-api-kind.enum.ts`, its constants) lists the three new kinds; labels are product names, the same in every language.

Update 2026-12-18 (slice `fin-prod-try-fixes`): a failed Try now shows the status and kind of refusal the vendor named (never its text); an out-of-credit answer from a coded search row marks the row and notifies admins once, as a search does; the Try cap default is 50000 micro-USD because the Apify Facebook search actor refuses a run capped under $0.024; the Substack sample is `lenny`.

## Update 2026-12-17 - what the first live jobs changed (slice `fin-live-jobs`)

- A job whose every search failed (sent more than 0, answered 0) ends COMPLETED_PARTIAL and gives the count and the dollar back even though free sources wrote a report (`endStatusOf`, `settlementOf`).
- Source type, strongest first: the host table, the public suffix (`gov`, `gov.xx`, `go.xx`, `mil`, `edu`, `ac.xx`), the search kind, a word in the host name, else OTHER; one merge gives one host one type.
- The job view (`toJobView`) is the owner's and never carries `costMicroUsd`, `searchCalls` or `pageFetches`; the ready notice links to `/deep-research/<jobId>` and carries `jobId`.
- Dashboard K2 divides answered requests by answered plus failed requests. The 150 citations are the setting `research.deepHandover.evidenceSources`.
- chat-service asks the plan allowance before every report section (`DeepResearchModelRunnerManager`); a refusal ends the report as partial.
- A page or API start with a named model first asks chat-service `POST internal/chat/deep-research/preflight` (`DeepWriterPreflightClient`, env `CHAT_SERVICE_URL`); a refusal is chat's own 429 and nothing is written or held, no answer is 503. The refusals it passes on are `DEEP_RESEARCH_MODEL_NOT_ALLOWED`, `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL` (tokens) and `DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED` (the writer model's free credit-model requests or credit are used up, 2026-12-18: the report would be refused after the searches were paid for); the last one is raised by chat-service from a wallet read and lets the start through when the wallet cannot be read. A repeated press with the same request key waits up to `research.deepAdmission.pendingWaitMs` (default 8000) and gets the same job. Dashboard coverage totals call the sent count `searchesSent`.

Update 2026-12-18 (slice `dr-launch-free-two`, public launch): the config defaults match what production runs. `DEEP_JOB_DEFAULT_SETTINGS` (used until an admin saves a row) and the column defaults of `research_job_configs` (migration `20261218120000_deep_research_launch_defaults`, defaults only, no row rewritten) are now `maxConcurrentJobs` 3 (following the load test) and `platformMonthlyBudgetMicroUsd` 325000000 (325 USD a month; the owner calls it temporary and may change it, it stays admin editable). Both remain per-row admin settings, not constants. Free plan allowance is 2 jobs a month (auth-service seed).

Update 2026-12-30 (slice `dr-schema-parity`): `schema.prisma` now says what these migrations built. It still declared
`maxConcurrentJobs` 1, so an administrator's first save on a fresh database wrote 1; and it did not declare the three
search indexes or the generated `searchDocument` expression, so the next generated migration would have dropped the
indexes and failed on `DROP DEFAULT` of a generated column. No migration and no stored row changes. Guard:
`__tests__/deep-job-schema-parity.spec.ts`; `prisma migrate diff` against a migrated database is empty
([change record](../changes/2026-12-30-research-schema-parity.md)).

## Update 2026-12-18 - catalogue probe job, block list and the worker beat

The catalogue admin screen imports pasted text or a file (dry-run preview, per-line errors, scanned like every upload), starts a polite catalogue-wide probe job that the research worker runs (one at a time, bounded, cancellable; nightly probe off by default), and blocks a domain from all reading (removal requests). Tables `research_catalog_probe_runs` and `research_blocked_domains`. The worker writes a short Redis beat each tick and `/health` reports `services.deepWorker` so the status page shows `research-worker`. Details: `apps/claw-research-service/CLAUDE.md`, ADR-307 (privacy and terms).

## Deep research numbers are registry settings (2026-12-18)

- The job-run numbers that sat in `deep-research.constants.ts` are now 13 registry keys `research.deepJob.*` (`modules/tunable-settings/settings/deep-job.settings.ts`, group "Deep research worker", all `Live`, fail mode default). Each seeded default equals the old constant, so the deploy changed nothing: back-off after 3 failed searches in a row, give up after 12, at most 5 resumes, saturated after 20 dry searches, 60 s plan retry, 30 s page phase, a follow-up word must be shared by 2 sites, 5 searches per slice, 8 derived and 4 site follow-ups per refill, a 24 h job lifetime, 20 jobs in the plain list, 600 sources on the detail page. A stored value outside its bounds is refused on write and, if already stored, falls back to the default.
- They are read once per slice into `DeepWorkerLimits` (it now includes `DeepJobRunLimits`, built by `readDeepJobRunLimits` in `utilities/deep-job-run-limits.utility.ts`), so a slice never sees two values of one key. `stopReasonBeforeSlice`, `sliceQueryRoom`, `slicePageRoom` and `refillPlanState` take the limits as an optional last argument and default to the seeded values. `maxConsecutiveFailures` is never lower than `failuresBeforeBackoff`. The admission service reads `jobTtlHours` (a job's `expiresAt`, set at start) and the jobs service reads `jobListLimit` and `sourcesShownLimit` through the optional `CachedSettingsReader`.
- What stays a constant, each with an `// invariant(...)` note: the admin-row floors and ceilings (`DEEP_JOB_QUERIES_MIN`, `PAGES_MIN`, `MINUTES_MIN`, `MINUTES_CEILING`, per-user, queue and daily ceilings, search-interval floor and ceiling; `security`), `DEEP_JOB_MAX_QUESTIONS` (request-schema cap, `security`) and the two Prisma transaction waits (`DEEP_JOB_TX_MAX_WAIT_MS`, `DEEP_JOB_TX_TIMEOUT_MS`; `provider-limit`, bound by the connection pool). Still frozen in `tools/tunables/baseline/claw-research-service.json` on purpose: the first-boot values of the audited admin job-limits row (`DEEP_JOB_DEFAULT_SETTINGS` concurrent, queued, per-user and search interval; the row is the setting, these only seed it), `DEFAULT_SEARCH_PROVIDER_TIMEOUT_MS` (seeds the built-in provider row, whose own timeout field is what an admin edits) and `DEEP_JOB_REPORT_STALE_MS` (reads a half-written legacy report as unavailable; a later slice may turn it into a key).
- Depth 5 pages: the built-in depth table holds 22 pages at depth 5 while the save route allowed 20 (saving the defaults answered 400). That fix is made in the `dr-admission` slice (`LEVEL_PAGES_MAX` now follows the registry max of `depthPages5`), not here.

## Update 2026-12-18 - money cap from the plan and the bought budget (ADR-311)

A job's cost cap is the one auth returns with the admission (the plan's per-job cap, or the budget minus the platform fee); the bounds row is the fallback. CONSUME reports the job's spend to auth. A job stopped by its cost cap still writes its report and ends COMPLETED. research-service drops any `marginBps` an older auth-service sends in the `budget` terms; the job's cap is the separate `maxCostMicroUsd` of the admission. Since 2026-12-30 no answer to a user carries the cap: `shownCapsOf` and `shownAllowanceOf` (`deep-job-view.utility.ts`) remove it from job and eligibility answers, and eligibility no longer sends a cost estimate (`deep-customer-answers.spec.ts`). New refusal `BUDGET_OUT_OF_RANGE` (400). See [ADR-311](../13-adr/adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md).

## Update 2026-12-18 - a start with no numbers is never the plan maximum, and the time limit covers the whole job (slice `dr-chat-start-bounds`)

Production QA found a chat-started Deep research job on an Unlimited plan that ran under the LARGE maximum (600 searches, 250 pages, 60 minutes), ended `TIME_CAP` after about 85 minutes wall time and cost about $1.10. Two causes, both fixed.

- **Starting numbers.** Chat sends no numbers, and the page sends only a number the person typed, so before this change both ran under the plan maximum (`effectiveCaps`: the lowest of ceiling, size, platform row, plan row and request, with nothing requested). A number nobody named now starts from three registry settings, `research.deepAdmission.defaultMaxQueries` (150), `defaultMaxPages` (100) and `defaultMaxMinutes` (30), and the same lower bounds still apply on top. A page user may name a higher number (up to the plan maximum, as before); chat has no field, so every chat job starts on the defaults. The eligibility answer gained `startCaps` (what a start with no choices runs under); the page shows it as the search field's placeholder and in the "this job may run" line, the field's `max` stays the plan maximum, and the cost estimate is for `startCaps`. A start where the person bought a budget (`budgetMicroUsd`, ADR-311) is not limited by these defaults: it runs up to the size and plan maxima and the budget's money cap stops it. Money settlement is unchanged: the money cap (the plan's, or the budget less the margin) still bounds every job.
- **The 85 minutes.** The wall-clock limit is the job's `activeMs`, which only the search and read slices added to. The concluding steps, NOTES (up to `research.deepNotes.stageSeconds`, 600) and the GAPS rounds (up to two, each followed by more searching and another NOTES), were never counted, and NOTES also ran in full after a `TIME_CAP`. They now run inside what is left of the job time plus `research.deepNotes.timeGraceSeconds` (new, default 120, 0 to 900), their elapsed time is added to `activeMs`, and a job whose time is used starts no further gap round. Report writing in chat-service happens after the job has ended and is not part of the job time. Time between slices (queue waits, back-off, restarts) is still not counted: the limit is working time, not wall time.

## The nightly check of the source catalogue

It is switched on in production since 2026-12-22 (500 sites a night). The shipped default stays off.

## Direct search, fetch and crawl follow chat's rules (2026-12-25)

- `POST /research/search` and `POST /research/fetch` check the research allowance per network call, then the monthly money limit (auth `may-start`, before any vendor call): 402 `PROVIDER_COST_BUDGET_EXCEEDED` at the limit, 503 when auth cannot answer (`DirectResearchMoneyService`).
- A priced vendor fee of such a request is reported to auth (`platform-cost`) as the user's cost. Chat's own web search uses these two routes with the user's token, so its fee is counted here.
- An account that chat refuses for an ended or unused trial is refused new search, fetch and crawl too, with the same code and message. Saved results stay readable.

## Money for one search or page read

`ResearchCallMoneyService` runs on every network call, from `ResearchUsageService.reserve` and `settle`: price is the
provider row's `costMicroUsdPerCall`, else `unitCosts.search[kind]` (platform call, page read and extraction use their
own unit cost). auth-service holds it only past the user's monthly money limit
([plan allowances](../business/plan-allowances.md)). Charged when the call delivered, released when it did not. What
was paid this way is left out of the cost `DirectResearchMoneyService` records toward the limit. Inside an included
Deep research job the call is asked too; inside a bought one it is not. A refused call is skipped like an allowance
refusal. If auth-service does not answer, a priced call is not sent.

SearXNG (the operator's own machine) and Ollama web search count as price 0 while none is stored. Every other
vendor with no stored price is refused past the limit: after a release, store prices for SerpAPI, Brave, Serper and
the other paid rows (seeded with none) in the admin settings.

## What one deep-research search call costs a job (2026-12-30)

The search service books each answered call at the row's own price, else the admin's price of its kind. The
deep job adds only what the dearer of the two exceeds that, so a priced row is booked once (before, every
priced call was booked twice). A generic row whose paging style is `NONE` or `PAGES_IN_ONE_CALL` sends no
request for page 2, so it is asked for one page only and nothing is stored or booked for a second.

Booked calls equal calls sent (DR-316, `deep-job-booked-calls.spec.ts`, counted at a fake vendor):

- The dearer-price difference is per request really sent (`searchRequestCount`): a cached answer adds nothing,
  a page that took two requests adds it twice.
- A search that gave up after sending (its units are released) is booked in full per request sent.
- A failed call is booked per request that left the service (`searchRequestCount` in the error details). Nothing
  sent (row refused before the send, daily cap spent) means nothing booked; a failure that says nothing counts as
  one request. A rate limit does not book the request turned away; the ones the same page sent before it are booked.

## Update 2026-12-30 - the job charge ledger

Only a job whose `pricePolicyVersion` is above 1 uses it, and this image starts none. `DeepJobLedgerService` holds money in
`research_job_charges` before every paid call: each search request (asked in `onNetworkCall`, before the usage lease),
planner, notes and gap model calls, the social round, and a vendor's read of one link.

| Row state  | Meaning                                                   | Job money                           |
| ---------- | --------------------------------------------------------- | ----------------------------------- |
| `HELD`     | about to be sent, or in flight, or its booking failed     | its most is in `heldMicroUsd`       |
| `SETTLED`  | it ran                                                    | hold ends, cost added to the job    |
| `RELEASED` | not sent, or turned away unbilled                         | hold ends                           |
| `UNKNOWN`  | sent, nobody knows whether it is billed; never sent again | hold stays, not booked to the owner |

- The hold is one `UPDATE`: spent + held + report reserve + this call stays at or under the cap, on a `RUNNING` job held
  by this lease. A refused search ends the searching; a refused model call or link read skips that step (a link is
  then read as a plain page).
- The operation id names the call (engine, query, page and request; prompt; link; the social round), so a restarted
  worker repeats the id and is refused instead of paying twice.
- Ledger money is kept out of the slice's spend tally (`ResearchSpendService.runOnLedger`), so it is added once.
- The job is booked at most what the call held; a higher real cost stays on the row (a job without a cap gets the real cost).
- A model call that was refused or never sent is released; one sent with no usable answer is unknown.
- Settlement turns rows still `HELD` into `UNKNOWN` under the job's row lock, then reads the job again and tells that cost.
  A cost that arrives later stays on its row.
- Known limits before a newer rule may start: the social round holds all money left, so a round that throws or a worker that
  stops during it ends the job at its cap; a custom provider that keeps page 1 after page 2 failed is booked for both requests.
- A search row with no price that is not free is not asked.
- Not held: plain page fetches, academic and free-source rounds, media. Caps per option: see the quote section below.
  Not built: a vendor lookup of an unknown call.
- Tests: `deep-job-ledger.spec.ts`, `deep-job-ledger-calls.spec.ts`, and `deep-job-ledger.postgres.spec.ts` with
  `DEEP_LEDGER_PG_URL` (a throwaway database: it deletes every job).

## Update 2026-12-30 - the report is paid from money kept for it (dark)

For a job whose `pricePolicyVersion` is above 1 and that has a limit. Jobs of today's rules keep nothing back and book nothing here.

- **Reserve.** At activation `research.deepHandover.reportReservePercent` of the job's own money (options not counted) goes to
  `finalizationReserveMicroUsd`. A hold of any other step sees the maximum less this reserve, so searching can never spend it.
- **Routes** (service token, the job's owner, exact bodies; an amount is refused as an unknown field):
  `POST /internal/research/deep/jobs/:id/report-funding` (what is left, prices per model), `.../report-calls` (a grant for one call) and
  `.../report-calls/result` (how it ended, with tokens). Another person's job or grant is a 404; unreadable prices are a 503.
- **A grant is a ledger row** (`fromReserve`, prices frozen in `modelRates`): one per operation, valid for
  `research.deepHandover.reportCallMinutes`. When the money does not cover the length asked for, a shorter one is granted, or `NO_ROOM`.
- **Booking.** `ANSWERED` settles at the frozen prices, at most what was held; the rest goes back to the reserve. `NOT_SENT` releases.
  `UNUSABLE` becomes `UNKNOWN`: the money stays out of the reserve and is not the owner's cost. `STOPPED_BY_OWNER` (the owner cancelled during
  the call) settles the tokens reported, because a cancel pays what was used; without tokens it is `UNKNOWN` too. A second booking changes nothing.
- **A lost answer.** `report-calls` with the operation of a call that is still open answers the same grant with the same end time; an operation
  that ended is `REPEATED`. `.../result` names a grant, or for `NOT_SENT` only the operation, for a grant that never arrived.
- **The last call.** When the job's time for its report is over, the writer is asked once more (`handover.lastCallAt`). From then on no call is
  granted; it has `research.deepHandover.retryMinutes` to send the sections it has, then the job ends without a report and all returns.
- **Month's spend.** A call booked after the search ended is added to the job's `ResearchCostEntry` as well.
- **Settlement waits** while a report call is `HELD`, up to `research.deepHandover.reportBookingWaitMinutes` after the job ended.
- Tests: `deep-report-funding*.spec.ts`, `deep-report-settlement.spec.ts`, and `deep-report-funding.postgres.spec.ts` with
  `DEEP_REPORT_PG_URL` (a throwaway database of its own: it deletes every job).

## Update 2026-12-30 - ending and showing a job with an accepted limit

For a job whose `pricePolicyVersion` is above 1; this image starts none. Jobs of today's rules send and show what they did before.

- **Start.** `admit` names the newest rule the image runs, only when that is above 1. The rule auth-service answers is stored
  on the job. A rule the image does not run is given back at once and the start answers 503.
- **End** (`settleDecisionOf`). The owner's cancel always CONSUMES with `CANCELLED_BY_OWNER`, before the first search too: it is
  charged what was used, zero included. A delivered report CONSUMES with `DELIVERED`. A stop by the platform, a failure, and a
  job without a report are RELEASED.
- **Facts** (`lineFactsOf`). Each option's cost and calls come from `research_job_charges`; the rest of the job's cost is the base
  line, so nothing is told twice. The base line counts searches, not requests: one engine of several is an answer, and
  "found nothing" is an answer. A search stopped by the job's own money or count limit, or by the owner, is not counted;
  searches still planned when the providers died or the time limit ran out (`TIME_CAP`) are counted as not done, never past
  the job's search cap. Option units already scheduled follow the same rule. The counts are in `planState.searchUnits`.
- **What counts as used** (2026-12-31). Only settled calls: a call that failed or never answered is not the owner's. One engine page can
  need several requests, and an adapter names each one that is not to be paid (`SearchAdapterContext.onNetworkCallUnpaid`): a later
  page that failed, a refused first request, a free engine asked in the vendor's place. The ledger marks it `UNKNOWN`: it stays in
  the platform's money and never reaches the owner's cost, which decides the full-price line.
- **Job view.** `GET research/deep/jobs/:id` adds `money` (`DeepResearchMoneyView`, worked out by auth-service). It is absent for a job
  of today's rules or an administrator, and null when auth-service cannot answer: the page still opens. The view and the list
  add `pause` (`reason`, `deadlineAt`, ...) while a job is paused (see "pause at the accepted limit" below).
- Tests: `deep-job-money.spec.ts`, `deep-job-ledger.postgres.spec.ts`, `deep-price-policy-newer.postgres.spec.ts`.

## Update 2026-12-30 - pause at the accepted limit, top-up and finish now (dark)

Only a job of the newer price rule paid from credit (`hasAcceptedLimit`) can pause, and no image starts one yet. A job of
the first rule ends at its cap as before. Code: `DeepJobPauseManager`, `ResearchJobPauseRepository`,
`DeepJobDecisionsService`, `utilities/deep-job-pause.utility.ts`.

- **When.** The worker stops with `COST_CAP` and nothing else would stop the job anyway (`pausesAtLimit`). A plateau, an
  outage, the search, page or time cap never ask for money. Pages it can still afford are read first; notes are not.
- **States.** `RUNNING -> PAUSED_BUDGET`; approve `-> EXTENDING`, then `-> QUEUED` (paid, same `createdAt`) or back to
  `PAUSED_BUDGET` (refused: new `pauseId`, same deadline); finish or the deadline `-> WRITING`; cancel `-> CANCELLED`.
  Every arrow is one conditional update on (`status`, `pauseId`, `pauseRevision`) that raises the revision. Deadlines are
  compared with the database's clock. A cancel already written down wins over a finish and over the deadline.
- **Choices at the start** (`budgetChoice`, `secondLimitMicroUsd` on `POST /research/deep/jobs`): `ASK` (default), `FINISH`
  (no pause), `CONTINUE_TO_SECOND_LIMIT`. The second limit is asked for only when the first is used up, once, under the key
  `auto:<jobId>`; refused, or past the platform's monthly limit, it becomes `ASK`. Chat starts send none.
- **Top-up.** `POST internal/deep-research/extend` at auth-service. The amount and the approval key (the pause id) are saved
  first; no answer, a 5xx or an unreadable one leaves the job in `EXTENDING` and the sweep asks again with the same key. After the
  decision deadline it asks once more and then finishes the job from what was found.
- **The platform's monthly limit** is checked in the transaction that accepts a top-up, under the advisory lock of starts and claims
  (`utilities/deep-platform-money.utility.ts`). A job in `EXTENDING` counts with what its top-up would add.
- **The report's share.** A raised limit raises `finalizationReserveMicroUsd` in proportion to the job's own part (`raisedReserveOf`).
- **Finish now** writes `finishReason` on the row. From then on no charge can be held, a running worker stops before its next
  search, and the job goes to its report without notes or gap rounds (`FINISHED_BY_USER`). A crash in between is finished by
  the next worker from the same column.
- **Time.** `research.deepJob.budgetDecisionHours` (24, 1 to 168). No answer in time = finish from what was found. Leaving a
  pause moves `expiresAt` by its length. A paused job holds no worker slot, but counts against its owner's active jobs and
  the platform's committed money. The sweep is the first step of the settlement loop (API role).
- **Refusals.** 409 `DEEP_RESEARCH_PAUSE_DECIDED` (late, or an older pause), 409 `DEEP_RESEARCH_NOTHING_TO_FINISH`, 402
  `DEEP_RESEARCH_NO_CREDIT_OR_LIMIT`, 429 `DEEP_RESEARCH_PLATFORM_BUDGET`, `DEEP_RESEARCH_NOT_ON_PLAN` when auth-service answers that the
  account may not use Deep research any more. The same approval sent twice is one top-up.
- **Not built:** notifications and emails. The web screens and the top-up range (`pause.topUp`, from auth's money view)
  came on 2026-12-31. Pausing by the owner: see the next section.
- **Tests:** `deep-job-budget-pause.spec.ts`, `deep-job-limit-choice.spec.ts`, `deep-research-routes.spec.ts`, and on a real
  PostgreSQL (`DEEP_PAUSE_PG_URL`, throwaway only) `deep-job-pause-race.postgres.spec.ts`: 50 random orders per race.

## Update 2026-12-31 - telling the owner, the cost of a cancel, audit lines (dark)

- **Notice.** `DeepJobNoticeService.notifyPausedInBackground`, called when `atLimit` leaves the job `PAUSED_BUDGET` and
  when the second limit is refused. Dedupe key: job and pause id.
- **Cost of a cancel.** The money view of a running job carries `cancelNow { chargedMicroUsd, returnedMicroUsd }`,
  worked out by auth-service with the function that settles a cancel. Calls in flight can still add to it.
- **Audit.** `pause` (at the limit, or the owner's own) and `resume` join the job's audit lines.

## Update 2026-12-31 - the owner pauses their own job (off by default)

Code: `DeepJobDecisionsService.pause/resume`, `DeepJobPauseManager`, `ResearchJobPauseRepository`,
`utilities/deep-owner-pause.utility.ts`. It reuses the pause columns and the one conditional update above.

- **Routes.** `POST research/deep/jobs/:id/pause` (no body) and `.../resume {pauseId, revision}`. Owner only (404 else).
- **Who may.** The switch is on, the job has an accepted limit (`hasAcceptedLimit`), it is `QUEUED` or `RUNNING` with no
  cancel or finish on it, its lifetime is not over and it was paused fewer than the allowed times. Otherwise 409
  `DEEP_RESEARCH_PAUSE_UNAVAILABLE`.
- **When it takes effect.** A job no worker holds pauses at once. A held one gets `ownerPauseRequested`; its worker stops
  between two slices (`DeepJobStep.PAUSE_FOR_OWNER`), so every search already paid for is booked and nothing new is sent.
  A cancel or a finish that arrives first wins. A money pause drops the wish.
- **While paused** (`PAUSED_OWNER`, reason `OWNER`): no worker, no call, no top-up (409), still one of the owner's active
  jobs and part of the platform's committed money. The time does not count against the lifetime.
- **Change focus while resuming.** `.../resume` also takes `focus` (and `disclosureConsent`, only with a focus). The new
  focus passes the same checks as at the start, the privacy question included. The one resume update stores it, empties
  `researchPlan` and marks `planState.replan`; the planner then writes a new plan and keeps the gap rounds already done.
  Sources, spend and limits stay: the job goes on with the searches, pages and minutes it has left, sent as
  `redirect { searches, pages, minutes }` on the job detail (absent when a redirect is not possible). Audit event
  `redirect`, with no text.
- **Ways out.** Resume (`-> QUEUED`, same `createdAt`, no money moves; allowed with the switch off). Finish now, with the
  pause id and revision (409 `DEEP_RESEARCH_NOTHING_TO_FINISH` before the first search). Cancel, charged as any cancel.
  The deadline, which ends it exactly as Finish now does (`FINISHED_BY_USER`); with nothing searched it fails and the
  money goes back.
- **Charges.** A pause changes no amount. Every end goes through the settlement that already exists.
- **Registry** (`research.deepJob.*`): `ownerPauseEnabled` (false), `ownerPauseMaxHours` (24, 1 to 168),
  `ownerPausesPerJob` (3, 1 to 10). Their product bounds how long a job can be held open.
- **Job detail** (only there): `canPause`, `pauseRequested`, and `expiresAt` once a pause has moved it.
- **Storage.** `ownerPauseRequested`, `ownerPauses` (migration `20261231180000_deep_job_owner_pause`, additive).
- **Not done:** no notification before the deadline, no audit event for pause or resume, a resume does not re-check the
  plan or a suspension (same as a top-up).
- **Tests:** `deep-job-owner-pause.spec.ts`, `deep-research-routes.spec.ts`, two cases in
  `deep-job-pause-race.postgres.spec.ts`.

## Update 2026-12-30 - quote, options and a cap for each (dark)

- `GET research/deep/quote` (signed in, `RESEARCH_USE`) passes auth-service's quote on. It answers `{quote: null, reason: null}`
  while this image runs only rule 1, for a user with no access, and when auth-service cannot answer.
- `POST research/deep/jobs` takes `options` with `budgetMicroUsd`; without a budget they are never sent. Since 2026-12-31 the
  internal chat start takes them too.
- The admit answer's `optionCaps` are stored on `research_jobs.optionCaps` (migration `20261231090000_deep_job_option_caps`,
  nullable) and never appear in a user answer.
- **Holds.** An option holds at most its cap (calls in flight and unknown ones count at their hold). The job's own line never
  holds into money given to options. A line nobody bought holds nothing. Which options have a step that does the work: next section.

## Update 2026-12-30 - the searches of the added options (dark)

`DeepJobOptionsManager` runs them, only for a job with a charge ledger and `optionCaps`. `DEEP_RESEARCH_IMPLEMENTED_OPTIONS` stays
empty, so no job has any yet.

- **Two shares.** `ownWorkBounds` takes the options' money out of the slice's money cap, so the job's own searches, pages and media
  stop at the job's share. An option's step passes its line key to every search and model call and stops at its own cap.
- **`EXTRA_LANGUAGES`** runs after the plan and before the job's own searches. The planner model writes up to
  `research.deepOptions.queriesPerLanguage` searches for each language sold, paid on the option's line, only in languages the job
  does not search already. No planner model, or no usable answer before a payment: nothing runs.
- **`EXHAUSTIVE_SEARCH`** runs once the job's own searching ended (money share, query cap, nothing new). A round is up to
  `research.deepOptions.queriesPerRound` new searches from the pages found, the sub-questions and the site list. Not after a
  cancel, "finish now", the time or page cap, or an outage.
- **Units.** One language or one round, kept in `planState.optionWork`. One answered search makes a unit done; a unit whose searches
  all failed counts and is not done; a unit the option's cap stopped before any search leaves the count; never ran is 0. Option
  searches count in the job's coverage, never in its query cap, its base units or its failure streak.
- **Limits.** Pages found by an option are opened with the job's own share; when that is used they stay listed, not read.
  A worker that dies between a paid search and its checkpoint never pays it twice, and its cost stays on the option's line.
- **Not built:** `AUDIOVISUAL_VIDEO` (the social round searches platforms by topic, it does not analyse video) and `SECOND_REVIEW`
  (needs the written report). Their money would only be set aside, so they must not be listed as implemented.
- Tests: `deep-job-options.spec.ts`, `deep-job-ledger.postgres.spec.ts`.

## Update 2026-12-31 - a cancel stops the pages of the current wave

`DeepJobPagesManager` asks the job's lease (`mayStart`) before each page and each platform link, not only between
waves. After a cancel, "Finish now" or a takeover no further page starts; one already being read finishes. A page that
never started is deferred: its place in the page cap is given back. The bandwidth pause is skipped too.

**More pages than the cap is not a broken cap.** The cap counts pages the job opened (`pagesUsed`). Sources whose text
came with the search results add to `pagesRead` and `pagesAttempted` only; the job page shows their number apart.

## Update 2026-12-30 - source access: page passages, provider text in Deep research, honest counts

Why: a large Deep research job found 426 sources, tried 100 (its page cap) and read 90, and the report
said hundreds "could not be opened". 326 links had never been tried.

- **Not opened = tried and failed.** The report evidence and both screens use `pagesAttempted - pagesRead`.
- **Brave LLM Context.** `BraveAdapter` asks `/res/v1/llm/context`, so each hit carries passages of the page.
  Row flag `llmContext: false` keeps the old web search. Settings `research.search.braveContextMaxTokens` and
  `braveContextMaxTokensPerUrl`. Price $5 per 1,000 requests: store it on the row or in `unitCosts.search.BRAVE`.
- **Ollama web search** hands its `content` on as `pageText`.
- **Deep research reads the provider's text.** `hitsOfPage` keeps it apart from the excerpt, which stays the short
  search snippet (`DEEP_JOB_SEARCH_SNIPPET_MAX_CHARS`), so a refused page and the switch-off case never store it;
  `DeepJobSearchManager` marks the ones that are long enough (`providerContentMinChars`) and that our own fetch would be allowed to
  open (`mayUseProviderText`), within the slice's `fetchesPerJob` and `pagesPhaseMs`; the checkpoint stores
  them `fetched`, `fetchTried`, `readRoute = VENDOR`. `research.useProviderContent = false` turns it off.

What each platform gives, measured 2026-12-30:

| Platform  | Our fetcher                  | Through search providers              | Through the paid platform reads (switches, off by default) |
| --------- | ---------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| News      | works; some sites 403/robots | long passages (Brave, Firecrawl, Exa) | page reader for a page we could not read                   |
| YouTube   | title and description only   | little text                           | Serpent search, transcript, comments                       |
| TikTok    | page is a script shell       | captions and page text (Brave)        | Serpent search                                             |
| Reddit    | robots refuses               | excerpts (Brave)                      | Serpent search (titles) and post comments                  |
| X         | robots refuses               | excerpts (Brave)                      | Serpent profile; Apify keyword search                      |
| LinkedIn  | robots refuses               | excerpts (Brave)                      | Apify post search                                          |
| Facebook  | robots refuses               | very little                           | Apify post search (dearest)                                |
| Instagram | robots refuses               | very little                           | Serpent profile; Apify hashtag                             |
| Quora     | robots refuses               | excerpts (Brave)                      | none                                                       |
| Telegram  | public channel pages work    | posts (Brave)                         | Serpent channel                                            |

The paid platform reads run in Deep research jobs only, each behind its `research.vendor<Platform>Enabled`
setting. All of them answered one small live call on 2026-12-30.

## Deep research queue cap for Free accounts (2026-12-30)

`research.deepAdmission.maxQueuedFreeJobs` caps the queued jobs of Free and no-plan accounts together
([ADR-341](../13-adr/adr-341-deep-research-jobs-run-first-come-first-served-and-never-pay-for-each-others-wait.md)).

## Deep research queue class and near copies (2026-12-30, security)

A trial or default plan counts as Free for the queue cap (`research_jobs.open_tier`). Only identical text loses its
citation number; a near copy stays citable and carries `sameOriginAs` (computed by code; chat-service writes the
`Same origin as [n]` line, and that wording is removed from web text). A page that addresses a model is numbered after
every other page, is counted once among identical ones, and never stands for a clean one.

Before anything is checked or sent, a source's title, excerpt and note lose invisible format characters and are composed
(NFC); the origin wording becomes `[removed]`, and text that addresses a model is dropped after that cleaning.
The cleaning also folds look-alike letters (NFKC) and removes default-ignorable characters. One verdict, on the page as
it arrived and as it would be sent, decides ranking, origin marks, notes and what the writer receives.

## Update 2026-12-30 - what counts as read, and injected web text

- **Read means the page's own words.** `readPlatformLink` treats an answer with provenance `snippet`, or a record
  with no caption, transcript or comment, as a failed read (`NOT_READABLE`): not in `pagesRead`, shown as not
  opened, the source keeps its search snippet. A vendor cost of such a read is not the owner's to pay.
- **Injection filter.** `filterPromptInjection` also matches with invisible characters removed, accents removed and
  Cyrillic or Greek look-alike letters turned Latin; it knows ChatML and `[INST]` tokens, hidden Unicode tag text,
  and an "ignore the earlier instructions" wording for every site language and Turkish. Only that family is covered
  in languages other than English.
- **Chat research.** A bundle item that instructs a model now keeps its link and sends no text (and no title when
  the title is the instruction); the `web_fetch` route answers with a fixed notice. Before this, chat warned and
  sent the text unchanged.
- **Compare and labs.** The chat gateway asks `/research/search` and `/research/fetch` with `forModel: true`: a
  result keeps its link and loses its snippet and page text, and a fetched page comes back with no content, so it
  is not counted as read. A caller that leaves the flag out (the research screens) sees the text as before.
- **Runtime crawl.** A page that instructs a model is stored with a notice in place of its text, no links, and its
  `injectionFlags`.
- **Deep research is less strict than claim comparison.** It uses `DEEP_PAGE_ADDRESSED_PATTERNS`: naming an AI
  assistant, a language model, two product codes or a `>>>` prompt no longer withholds a page.
- A page that quotes such an instruction (an article about prompt injection) is withheld too.
- **Linked pages and videos (chat).** The detector moved to `@claw/shared-utilities` (`detectPromptInjection`).
  chat-service screens platform records, video descriptions, captions and downloaded transcripts before a model sees
  them ([chat guide](service-guide-chat.md#platform-links-in-chat-2026-12-04-adr-271)).

The injection detector also flags a lower-case "from now on ... do anything now" order (2026-12-31); the research benchmark accepts a withheld page only for its hostile pages.

## Update 2026-12-31 - consent before sensitive text leaves, and a voice start (dark)

Switch: `research.deepJob.disclosureCheckEnabled`, default off.
[ADR-352](../13-adr/adr-352-deep-research-asks-before-sensitive-text-leaves.md) lists what is not covered yet; read it
before turning the switch on.

- `POST /research/deep/disclosure-check` `{ topic, questions?, focus? }` returns `findings[{category, excerpt}]` (masked),
  `revision`, `recipients`, `sendAsWrittenAllowed` and `redacted`. Local patterns; stores nothing, sends nothing.
- `POST /research/deep/jobs` takes `disclosureConsent { revision, locale }`. Refusals (409):
  `DEEP_DISCLOSURE_CONSENT_REQUIRED`, `DEEP_DISCLOSURE_CREDENTIAL`. A consent that cannot be stored is a 503.
- `GET /research/deep/eligibility` adds `disclosureCheck`.
- Table `research_disclosure_consents` (migration `20261231143000`, additive; rows stay when a job is removed).
- The slice asks `DeepDisclosureService.mayDispatch` first and again before the hand-over to the writer; a missing or
  withdrawn record ends the job `CONSENT_MISSING`.
- `POST /research/deep/jobs/:id/consent/withdraw`: owner only (404 otherwise), 409 `DEEP_DISCLOSURE_WITHDRAW_LATE` once
  the report is being written or the job is over. `GET /research/deep/jobs/:id` adds `consentActive`.
- `POST /internal/research/deep/jobs` (chat-service) takes `focus` and `disclosureConsent`. Before this, a chat send with
  a focus was refused, because the schema is strict and did not name the field.
- Health, money and confidential words: `deep-disclosure-words.constants.ts`, 13 languages, three tests each.

## Update 2026-12-31 - reuse of public research (off), labelled lines, dates

- **Reuse** ([ADR-354](../13-adr/adr-354-deep-research-reuse-keeps-public-addresses-only.md)). `DeepReuseService`:
  `publish` runs when a job ends (after settlement, completed jobs only); `find` runs at a job's first search and adds the
  addresses as `REUSE` links. Table `research_public_artifacts` (migration `20261231173000`). Settings
  `research.deepReuse.enabled` (off) and `research.deepReuse.maxAgeHours` (24). Turning it off stops reading and writing
  at once. Stored rows are deleted when a later eligible job ends and they are older than the age; while the switch is
  off nothing is deleted, but nothing is served.
- **Threats and controls.** Leak of one user's research: no owner, topic or text column; chat-started, focused or
  question jobs never take part; exact match only. Private address: credentials, access parameters, opaque runs, ports and
  local hosts are refused on write and again on read. Hostile page: pages that address a model are not kept, and a later
  job filters what it reads as usual. Stale facts: age limit, and the page is opened again. Residual: the topic check is
  a pattern check, and timing may hint that a page was cached.
- **Platform records.** Each line is labelled (`Title`, `Author`, `Caption`, `Transcript`, `Comment (opinion)`) inside the
  same 600 character line cap. No audio or frames are sampled by a Deep research job.
- **Dates.** A claimed publication date more than two days ahead is stored as unknown.

## Deep research report: versions and translation (2026-12-31, ADR-356)

Module `modules/deep-report` (owner only, `RESEARCH_USE`; another user's job is 404, a job without a written report 409):

| Route                                                           | Does                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /research/deep/jobs/:id/report`                            | current version, version list, whether translation is on                                  |
| `PUT /research/deep/jobs/:id/report` `{markdown, baseRevision}` | saves a new version; 409 when `baseRevision` is stale or the version limit is reached     |
| `GET .../report/revisions/:revision`                            | one version; 0 = as written                                                               |
| `POST .../report/translations` `{locale}`                       | 202; starts or answers the saved translation; 409 off, 429 day limit, 503 no priced model |
| `GET .../report/translations/:locale`                           | `NONE`, `PENDING`, `READY` or `FAILED`                                                    |

Settings `research.deepReport.*` (group "Deep research report"): `translationEnabled` (off),
`translationDailyCapMicroUsd`, `translationsPerUserPerDay`, `translationCacheSeconds`, `translationChunkChars`, `translationCallSeconds`,
`translationStaleMinutes`, `maxRevisions`. Tables: `research_report_revisions`, `research_report_translations`,
`research_translation_spend` (platform money, no text). The `PUT` alone may carry 1 MB.

## Deep research report body limits (2026-12-31)

The default JSON limit is 100 kB, in **bytes**; a report is limited in **characters**, up to 3 bytes each. Two routes
are raised (`app/constants/body-limit.constants.ts`), both derived from `research.deepHandover.reportMaxChars`:

| Route                                          | Who gets the raised limit                               | Sized for                            |
| ---------------------------------------------- | ------------------------------------------------------- | ------------------------------------ |
| `POST /internal/research/deep/jobs/:id/report` | the service token only                                  | the setting's maximum (about 6 MB)   |
| `PUT /research/deep/jobs/:id/report`           | a request carrying a Bearer token (guards still decide) | the setting's default (about 1.2 MB) |

Before this, the writeback answered 413 for a long report and chat-service counted it as refused, so a paid report was
lost. The writeback goes service to service; nginx answers 404 for `/api/v1/internal/*` and allows 75 MB elsewhere.
Raising the setting above its default does not raise the edit limit.

The ceiling is `DEEP_RESEARCH_REPORT_CHARS_CEILING` (2,000,000, `@claw/shared-types`): the setting's maximum, and what
chat-service reads back with the evidence. It used to cut a report at 500,000.

## Deep research: the lease while planning (2026-12-31)

A lease is `research.deepWorker.leaseMs` (120 s) plus the search interval of every job the worker runs: 122 s by
default. Planning in every language takes up to five model calls of `research.deepPlanner.callTimeoutMs` (30 s) each and
two rounds of model lookups, so it outlasts one lease.

- `renewSliceLease` (`utilities/deep-slice-lease.utility.ts`) gives a full lease before every lookup and every paid call
  of the planner and of the added-languages option. The gap round uses the notes step's `keepLease`.
- It answers false when the job was taken over, cancelled or told to finish: no further model call is paid. A job taken
  over writes nothing (`savePlan` is fenced); a cancelled one ends at its next check.
- Keep the call time well under the lease: one call is not renewed while it runs.
- Tests: `deep-planning-lease.spec.ts`, `deep-job-options.spec.ts`, `research-job.postgres.spec.ts`.

## Update 2026-12-31 - video option and second-review holds (dark)

- `DeepJobVideoManager` runs when the job's own searching is over: it picks the unread YouTube links it found, reads one
  transcript per slice through `PlatformReadService` and holds `cap / planned` on the `AUDIOVISUAL_VIDEO` line first. A
  read with words is settled; a billed or unanswered read without them is an unknown charge; anything else is released.
  Frames and audio are never read.
- `deep-report-funding` accepts `lineKey: SECOND_REVIEW`: the call is held on that line within its cap, never from the
  report's reserve. The evidence says `secondReview: true` when the job bought it.
- Tests: `deep-job-video.spec.ts`, `deep-report-funding*.spec.ts`.

Readers of a shared link (signed in only; an anonymous call is 401):

| Route                                                              | Answer                                                                     |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `POST /research/deep/shared/translations` `{token, locale}`        | 202; starts or answers the saved one; 404 link, 409 off or unfinished, 429 |
| `POST /research/deep/shared/translations/status` `{token, locale}` | reads only, never starts one                                               |

The stored translation is the owner's too, so one version is paid once per language. Finished ones are cached in Redis
under `research:deep-translation:<job>:<revision>:<locale>`.

## Update 2026-12-31 - private share link of a deep job (ADR-355)

| Route                                        | Who                   | Answer                                                                 |
| -------------------------------------------- | --------------------- | ---------------------------------------------------------------------- |
| `GET /research/deep/jobs/:id/share`          | owner, signed in      | `{ available, active, createdAt, expiresAt }`                          |
| `POST /research/deep/jobs/:id/share`         | owner, `RESEARCH_USE` | `{ expiresInHours: 2, 3, 12, 168, 720 or null }` gives the token, once |
| `DELETE /research/deep/jobs/:id/share`       | owner, signed in      | 204                                                                    |
| `DELETE /research/deep/admin/jobs/:id/share` | admin                 | `{ removed, blocked }`                                                 |
| `POST /research/deep/admin/shares/takedown`  | admin, `{ token }`    | `{ removed, blocked }`                                                 |
| `POST /research/deep/shared`                 | anyone, `{ token }`   | the public view, or one 404 `DEEP_SHARE_NOT_FOUND`                     |

Threats and their tests (`deep-research/__tests__/deep-share.spec.ts`):

1. Guessing: 256-bit token. Load: 60 reads a minute per address in the service, counted after routing so no
   spelling of the path avoids it, and at nginx too (a backslash spelling misses the nginx block and its 4k body
   cap); 600 per link (both are settings). No service-wide ceiling.
2. Stolen database copy: only a keyed hash is stored.
3. Stopped, replaced, expired, removed or deleted-account link: one 404, read from the database every time.
4. Another user on the owner routes: 404.
5. Data leak: the view is an explicit field list; secret-shaped report text is redacted.
6. Token in logs: it is never in a URL; `req.body.token` is redacted.

7. Harmful content: `research.deepShare.enabled` (off by default) turns every link off; `user.deactivated` removes a
   suspended or banned user's links (status suspension, admin ban, automatic suspension, attack block). Lifting the
   ban does not bring them back. The event can be lost (`publish` drops it when the broker channel is down), so every
   read of an otherwise live link, translations included, also asks auth-service `POST /internal/users/blocked`
   (`DeepShareOwnerClient`, timeout `research.deepAdmission.allowanceTimeoutMs`). A blocked owner is the same 404 and
   the links are removed then. No answer from auth-service is a 503 `DEEP_SHARE_UNAVAILABLE`, never a page.
8. A reported link: the admin takedown takes the token from the link (or the job id), removes the link, blocks the
   job from being shared again (`research_job_share_blocks`, no unblock route) and writes an audit event. `blocked:
false` means nothing was found, for example because the owner had already replaced that link.
9. Addresses in the report text are cleaned like the source list: user names, passwords and token-like values go.

The public page shows the version of the report the owner last saved (ADR-356). A signed-in reader can have it translated (below). The report shows
the owner's question in its headings, and the dialog says so. Redaction is a best effort.

Once the owner has saved a version, the public view says `edited: true` (the page then reads "Edited by the person who
shared it" instead of the AI line) and lists only the sources the saved text still cites, by `[n]` or by address. An
address is cleaned from `http` to the next space, so a bracket cannot hide a token. Takedown and unblock:
[runbook](../11-runbooks/runbook-deep-research-shared-link-takedown.md).

## Update 2026-12-31 - saturation waits for every language, and the report says why a language is missing

- **Stop rule.** A job ends as `SATURATED` only after `research.deepJob.maxDryQueries` searches in a row found nothing
  new **and** no planned language is still waiting for its first search (`deep-initial-coverage.utility.ts`). A search
  that was sent and failed counts as tried. The query, time, money and page caps still end a job as before.
- **Report line.** chat-service now keeps `coverage.languageOutcomes` (its schema used to drop it) and the code-written
  coverage line names, in the report's language, the languages with no relevant result, with a failed search and never
  searched. The report's own language is never listed as not searched.

## Update 2026-12-31 - routing, language and date scope, stop rules, source marks

- **Scope.** `POST /research/deep/jobs` accepts `languageScope` (`SINGLE`, `AUTOMATIC`, `CHOSEN` with
  `researchLanguages`, `ALL`), `dateScope` (`AUTO`, `DAY`, `WEEK`, `MONTH`, `YEAR`, `ALL_TIME`, `CUSTOM` with
  `dateFrom`/`dateTo`). Stored in `planState.scope`; a scoped job takes no reused addresses. The internal chat start
  takes the same fields, checked the same way.
- **Languages.** `DEEP_RESEARCH_LANGUAGES` (shared-types) is the "all" list. Missing languages are asked of the planner
  role in batches, inside the job's money cap; first searches are never held back for a later round.
  Tags match by primary language (`zh` is `zh-Hans`), and a kept query takes the asked tag. Tallies are read without case.
- **Dates.** `deep-research-scope.utility.ts`; the planner reply may carry `recency` and `eventDate`. Filters
  `publishedFrom`/`publishedTo` are part of the search cache key.
- **Routing.** `research.deepRouting.adaptiveEnabled` (off), `.sampleQueries`, `.enginesPerQuery`
  (`deep-routing.utility.ts`). Options' searches always ask every row.
- **Stop.** `research.deepStop.maxQueriesWithoutNewSite`, `research.deepStop.minNewSitesPerRound`; each round's sites,
  conflicts and weak sub-questions are kept in the plan's `rounds`.
- **Marks.** `deep-source-agreement.utility.ts`: evidence sources carry `primary`, `corroboratedBy`, `differsFrom`.
  `primary` comes from the address only. Sources agree only when one side's figures are all in the other's; figures that
  merely overlap (the same year) mark nothing. Page text that imitates a mark is removed.

## Who counts as a primary source

`verifiedSourceTypeOf` grants the mark from the curated host table and government or academic suffixes only,
never from words in a host name.

## Update 2026-12-31 - a daily cap on every paid search vendor

The cap above covered SerpAPI only, and a search built without the counter asked every row. Now `SearchDailyBudgetService` takes one call from the vendor's day before any paid row is asked, and with no counter a paid row is not asked.

| Row                                          | Counted against                                   | Setting                                           |
| -------------------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| SerpAPI                                      | `research:serpapi:calls:<date>` (unchanged)       | `research.search.serpApiDailyCallCap` (8)         |
| Tavily, Exa, Firecrawl, Brave                | `research:search:calls:<KIND>:<date>`             | `research.search.paidProviderDailyCallCap` (5000) |
| Generic HTTP (one per billed page)           | `research:search:calls:<vendor or row id>:<date>` | `research.search.paidProviderDailyCallCap` (5000) |
| SearXNG, Ollama web with no price on the row | not counted                                       | -                                                 |

The cap is per vendor, not one total. 0 asks no such vendor. An unreadable counter leaves every paid vendor out, so a Redis outage leaves only the free providers. Connection tests, the admin "try this provider" search, the out-of-credit recheck and the paid platform reads of a Deep research job (`vendor-read`) are not counted here.

Logs: a failed adapter health check and `search.provider_error` log the error's name and a fixed sentence, never its own text, which can quote a key (an invalid header value names it).

## Update 2026-12-31 - an error inside an HTTP 200, and which route reads which source

- **An empty answer that carries an error is a failure.** Many vendors answer HTTP 200 with `success: false` or an `error`
  and no rows; that used to read as "nothing found". `replyCarriesError` (`provider-reply.utility.ts`) is asked only when
  the answer gave no rows, so an error beside a list never throws results away. The warning is fixed text.
- **SerpAPI** writes "no results" and real failures in the same field: `serpApiReplyFailure` tells them apart, and its
  used-up text becomes the out-of-credit signal.
- **Health checks** use `healthOfReply`, so such a provider is not shown as healthy. Platform reads
  (`extractVendorItems`) follow the same rule.
- **Known limits:** SearXNG with every engine unresponsive still reads as empty. DataForSEO's "no results" task code is
  shown as a failure; the code is not verified against a live answer.
- Which shipped route reaches which kind of source, and which are off:
  [coverage](../../context/deep-research-coverage.md), pinned by `source-access-matrix.spec.ts`.

## Update 2026-12-31 - more social rounds (off)

`research.deepGaps.socialRounds` (0 to 5, default 0) lets that many gap rounds also ask the paid social rows, with the first
new query about a weak sub-question, inside the job's money limit. 0 keeps the one social round on the topic.

## Update 2026-12-31 - a notice before a report is deleted (off)

- `research.deepAdmission.expiryNoticeDays` (0 to 30, default 0 = nobody is told). The retention sweep reads
  `listExpiring`: reports whose `reportExpiresAt` falls in that window, not removed, not told yet.
- `DeepJobNoticeService.notifyExpiring` sends `DEEP_RESEARCH_EXPIRING`, once per job, with no topic in it.
  `expiryNoticeAt` (migration `20261231T2238_deep_job_expiry_notice`, additive; on Prisma 7 it was `20261231210000_deep_job_expiry_notice`) is written only after the broker took it,
  so a lost notice is tried at the next sweep and a repeat is dropped by the dedupe key.
- Turning it on also tells the owners of reports already inside the window. Deploy auth-service first.
- Nothing here moves a delete date.

## Update 2026-12-31 - the largest job, on mocks

`deep-extreme-profile.spec.ts` runs one job through 1,000 searches, 6,000 provider calls and 60,000 results: 19,986 links
kept, 700 pages tried, 595 read, inside every cap. It proves the logic, not memory or speed on a real server.

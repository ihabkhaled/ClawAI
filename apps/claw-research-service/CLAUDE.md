# Claw Research Service — Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Dynamic search, fetch, scrape, repo-clone, and evidence orchestration service. Owns the DB-backed SearchProvider registry so every provider can be managed via admin UI instead of `.env`. Runs on port **4016** with its own PostgreSQL database (`claw_research`).

## Tech Stack

- NestJS 10 + TypeScript (strict)
- PostgreSQL + Prisma
- Redis (cache and rate-limit state)
- RabbitMQ (event publishing)
- Zod (DTO validation)
- AES-256-GCM for secret-at-rest (shared encryption key)
- A public page that shows a user's content never relies on `user.deactivated` alone (it can be lost): ask
  `DeepShareOwnerClient` on the read and refuse when auth-service does not answer (ADR-355).
- JWT via `@claw/shared-auth`

## Architecture

```
Controller → Service → Repository (data access)
                     → Manager (orchestration, multi-step flows)
                     → Adapter (provider-specific HTTP)
```

## Owned Tables

- `SearchProvider` — DB-backed provider definition (Tavily, SearXNG, Ollama Web, …). A row is askable only if not archived, not out of credit, and (a template row or generic kind) it has a key or needs none. Archive renames the row and drops its key; DELETE archives. Every admin action is audited (ids and names only, never a key).
- `SearchProviderTemplate` — vendor templates seeded by slug at boot (insert only; an admin-changed system template is never overwritten). An admin edits one with `PATCH /research/search-provider-templates/:id` (label, address, timeout, priority, price, config, `enabled`; address must be public https, config must hold no key-shaped value and keep a readable mapping; audited as `search_provider.template_updated`). `enabled=false` hides it from "add from a template" and refuses a new row from it; rows already made keep working. Seed rows start off with no key ("needs key"); the seed never touches an existing name.
- `SearchRun` — one search execution with its normalized results.
- `FetchJob`, `PageCache` — `FetchService`'s job ledger (incl. `servedBy`,
  `archivedAt`) and 15-minute page cache.
- `FetchStrategyConfig`, `HostStrategyMemory` — the fetch escalation chain
  (ADR-121): per-tier enable/tier/timeout/base URL, and per-host "what last
  worked" memory.
- `ResearchRun` (now with `threadId`), `ResearchSource` — research runs and the
  evidence store (research engine B1, see below).
- `ResearchPlatform` — the platform registry (research engine B3, see below).
- `ResearchCatalogSource`, `ResearchCatalogProbe` — the source catalogue (see "Source catalogue" below).

## Paid search has a daily cap per vendor

- Every paid row takes one call from `SearchDailyBudgetService` before it is asked; no counter means not asked. A new free kind goes into `RESEARCH_FREE_WHEN_UNPRICED_KINDS`.
- An adapter whose one request is billed as several pages passes that number to `onNetworkCall(billedPages)`; units, tickets and the vendor's day all count it.
- A test that builds `SearchExecutionService` by hand passes `UNLIMITED_DAILY_BUDGET`.
- An adapter never logs a caught error's own text (rule 19): use `describeSecretBearingFailureForLog`.

## Who pays for a direct search or fetch

- The two public routes run inside `DirectResearchMoneyService.run`: money limit first, priced vendor fee reported after.
- A trial refusal from auth is never swallowed by the allowance catch; other auth failures behave as before.

## Fetch invariants (ADR-121 — every fetch, every tier)

- The domain lists judge every redirect hop and the final address, for every purpose, `USER_LINK` included, and a cached
  page's final address. A sibling that follows redirects itself asks `internal/research/page-pictures/allowed`.

- `FetchService.fetchPage` is the only fetch path: domain policy → robots.txt
  (RFC 9309, a Disallow is a 403 before anything is fetched or billed) → cache
  → `FetchStrategyOrchestratorService`.
- **One exception to robots.txt (ADR-121 addendum 5): a single link the user typed**
  (`FetchPurpose.USER_LINK`, filled only from chat's `userLinkUrls`, never from a model, planner,
  search hit or page link). It is read despite a Disallow, and an unreachable robots.txt does not
  limit it to the archive. It takes a per-site speed limit instead (`HostReadLimiterService`; full →
  429 `FETCH_HOST_BUSY`, nothing fetched or billed; a fresh cache hit takes no turn). Domain policy,
  SSRF, size limits and the 401/451 stops still apply. In a site crawl only the typed start page is
  `USER_LINK`; crawled pages, search results, `web_fetch` and `POST /research/fetch` obey robots.txt.
- Tiers: official API → plain → impit (TLS impersonation) → Patchright →
  Crawl4AI/FlareSolverr/Firecrawl sidecars (compose profiles via
  `CLAW_SCRAPER_PROFILES`, DB-disabled by default) → Jina Reader → Wayback.
- Crawl4AI needs `CRAWL4AI_API_TOKEN` (AppConfig) — the same secret the
  `crawl4ai` container gets. It is sent as `Authorization: Bearer`, never
  logged; missing → `supports()` false, the tier is skipped with one warning.
- `ENOTFOUND`/`ECONNREFUSED` is a dead page only from a tier in `STRATEGIES_CONNECTING_TO_ORIGIN`; from a sidecar, the
  headless browser, the reader or the archive it means OUR helper is down, and the chain goes on.
- 401/451 stop the chain; captcha/429/404/robots-unreachable → archive only;
  FlareSolverr only after a JS interstitial. ≤ 6 attempts, ≤ 60 s.
- Any HTTP an adapter does itself goes through `followRedirectsSafely` (each
  hop SSRF-checked before it is sent). HTML ends in `extractPageContent`.
- Third parties (reader, archive) get public, token-free URLs only.
- Log lines: `fetch.attempt`, `fetch.served`, `fetch.failed`, `fetch.refused`.
- **Provenance leaves the service (ADR-121 addendum 2).** `FetchResult.servedBy` + `attempts`
  (`FetchAttemptSummary`: kind + outcome ONLY — never a URL, status, body or error text) are
  copied onto `EvidenceItem.fetch` by `fetchProvenanceOf` (evidence-builder utility) in the
  three evidence converters (direct fetch, search fetch, site crawl). A cache hit has no
  `servedBy`, so its item has no `fetch`: not measured, not claimed. chat-service narrates it.
- **Render hint (ADR-121 addendum 3).** `render: 'js'|'stealth'` (`FetchRenderHint`) on the
  research DTO / `FetchRequestDto` reaches `EscalationOptions.renderHint`;
  `orderChainForHint` only reorders the enabled chain, AFTER `PINNED_FIRST_KINDS`
  (`OFFICIAL_API`, `HTTP_PLAIN`): an evasion-class tier never runs before plain. Never use it
  to enable a tier or skip a gate.
- **Tool fetch (ADR-121 addendum 4).** `POST /internal/research/fetch` (`FetchInternalController`,
  `ServiceTokenGuard`, `{userId, url, render?}`) -> `FetchService.fetchPageForTool`: same chain,
  returns `ToolFetchView` (no raw HTML). Caller is chat-service's `web_fetch` tool.
- **Thin content is not read (2026-11-22).** `isThinContent` (`thin-content.utility.ts`) marks a
  2xx/3xx HTML result `EMPTY_JS_SHELL` when its final text is a script shell, a social-card
  link-preview stub (what chatgpt.com serves a bot), a "enable JavaScript" wall, or tiny text on
  150 KB+ of scripts; the chain escalates to a rendering tier. All-thin → `markThinResult`
  (`[Page content not readable]` notice, `thinContent: true`, evidence `fetch.thin`). Never
  present a thin page as read.
- **Site adapters + embedded state.** `extractPageContent` tries `SITE_ADAPTERS` (one table,
  `constants/site-adapters.constants.ts`) and, for thin visible text, `extractEmbeddedStateText`
  (JSON-LD, `__NEXT_DATA__`, `__NUXT_DATA__`, JSON scripts, `window.__*STATE__` JSON, React Router
  stream). They parse the HTML already fetched only: no request, no eval, no credentials. Add a
  site by adding a row; keep it public-data only. `FetchResult.extraction`/`siteAdapter` record it.
- How to add/enable/prove a tier: `skills/add-a-fetch-strategy.md`.
- _(future)_ `EvidenceBundle`, `ScrapeProfile`, `CloneJob`.

## The plan gate on user routes (2026-11-30)

- Every user route that spends a search or a page read asks the plan's research unlock (`allowResearchMode`) through
  `ResearchAccessGuard`: `POST /research/search`, `POST /research/fetch`, `research/crawl/runs`. `RESEARCH_USE` alone
  is not enough (every user holds it, and the coding agent calls these routes with only a user token). 403
  `PLAN_FEATURE_DISABLED` before the body is read; unreadable entitlements = 503 `ENTITLEMENTS_UNAVAILABLE`.
- `internal/research/*` routes take the service token and no plan guard: their caller applies the gate.
- A new user route that spends takes `@UseGuards(ResearchAccessGuard)` and a case in
  `research-routes-plan-gate.spec.ts` (a real HTTP app: global `PermissionGuard`, guards, pipes, filter).
- The guard reads entitlements with `enforceTrial: false`, so an expired trial is judged by the fallback plan.
  chat-service refuses an expired trial outright.
- The `WEB_SEARCH` / `WEB_FETCH` / `WEB_EXTRACT` allowance is enforced (next section).

## The web search, fetch and extraction allowance (2026-11-30)

[Guide](../../docs/04-backend/service-guide-research.md#the-web-search-and-web-fetch-allowance-2026-11-30).

- **Reserve before the network call, settle after.** `ResearchUsageService.reserve` / `settle`, or a
  `ResearchUsageLease` for one provider or platform call. A count without a verdict stops nothing.
- **Consume only what was delivered.** Everything else is `RELEASE`.
- **A plan refusal is `PLAN_FEATURE_DISABLED` (`isAllowanceRefusal`)**, never a provider failure: no breaker count.
- **`WEB_EXTRACT` too:** one unit per page in `ResearchManager.runExtract`, consumed only when extraction returned
  text. A refusal never fails the run: warn, stop extracting, keep the read text, never name `web_extract` unless it
  ran. There is no `record` (count without a verdict) any more; do not bring it back.
- Unreachable auth allows; an unreadable answer is a 503. Deploy auth-service first.

## SSRF refusal reports (ADR-233)

- Only the runtime crawl reports (`RuntimeCrawlManager` via `common/services/abuse-signal-reporter.service.ts`).
  **Never add a caller that cannot prove the user supplied the URL:** `POST /research/fetch` is also called by chat's
  compare enricher (search-result URLs) and the coding agent (model URLs); `internal/research/runs` intents carry
  planner URLs and the platform's own site; `internal/research/fetch` is the model's tool. A victim is never punished.
- The reporter decides "internal" itself (`internalHostOf`: syntax, then DNS), so a caller only says a user URL failed.

## The Ollama web key comes from the connector (2026-11-29)

`SearchProviderService.buildContext` is async: a keyless `OLLAMA_WEB` row borrows the Ollama
connector's key (`modules/search/clients/ollama-connector-key.client.ts`, needs
`CONNECTOR_SERVICE_URL`). Only for `isOllamaCloudBaseUrl` on both sides. Never widen that check:
it is what keeps the key from a custom base URL. Never log the key.

## Search invariants (ADR-210)

- `POST /research/search` without `providerId` runs EVERY enabled + ACTIVE provider in parallel and returns only after all settled (success, failure or `min(timeoutMs, 20 s)`). No quorum, no early return, no hard-coded provider count.
- A provider that times out is one recorded failure with fixed text (`Provider <name> did not answer in time and was left out of this search.`). A research **run** survives a total search failure when a linked page, an expansion or a platform API answered: it adds `SEARCH_TIMED_OUT_WARNING` / `SEARCH_FAILED_WARNING` (`research/constants/search-failure.constants.ts`) and fails only when nothing at all produced evidence. A plan refusal still ends it. Never put a provider's own error text in a warning.
- Never re-call providers after a total failure: one call per provider per search, then `SEARCH_FAILED`. A `SearchRun` always ends `COMPLETED` or `FAILED`.
- Response fields `mode` and `providers[]` and result `providers` are additive; do not rename the older fields (chat-service and threads-service read them).
- Merged scores are rank-based per provider. Explicit `providerId` keeps the provider's own scores and skips the merge and the breaker.
- Breaker decisions are per process, in memory (`SearchProviderHealthService`); an OPEN breaker is mirrored to Redis (`research:breaker:<id>`, TTL = cool-down) and read once per provider after a restart (B1). Adapter code inside a provider must also be parallel (Ollama DuckDuckGo + Bing).
- Each adapter network call holds one `WEB_SEARCH` unit, so N units per search, consumed only when the provider answered. That policy is the owner's; do not change counting silently.

## Parallel fetch batches (ADR-211, 2026-10-31)

- Page work in a research run is batched, never one page at a time: search hits (top 8, max 2 per host) and pasted URLs (max 6) go through `runFetchBatch` (`modules/research/utilities/fetch-batch.utility.ts`): 6 hosts at once, a host's URLs serial, one 30 s cap per phase, unfinished = `TIMEOUT`. Caps are constants (`EVIDENCE_FETCH_*`, `CRAWL_GLOBAL_WORKER_CAP`, `CRAWL_SITE_CONCURRENCY`), not env.
- New fetch loops use `runFetchBatch`, not a bare `for`/`Promise.all` over a list. Cap every batch input first.
- Crawl page fetches go through `SiteCrawlManager.pageSlots` (process-wide 12). Do not add a crawl path that bypasses it.
- Response fields are additive: `items[].fetchStatus`, `bundle.fetchReport`, `bundle.fetchSummary`. Never rename or remove existing fields (chat-service and threads-service read the bundle).
- Fetched-page snippet length comes from the shared 96 000-char budget in `buildEvidenceBundle` (floor 1 500); do not add a second truncation.
- SSRF, robots and size limits are unchanged and live in `FetchService`; a batch only reports them per URL.

## Evidence store, thread memory, multi-query (research engine B1+B2, 2026-11-28)

Plan: `docs/implementation/autonomous-research-engine-plan.md` §4 B1/B2.

- **Additive fields only.** The research DTO (user + internal route) takes optional `threadId`,
  `queries` (≤ 12 × ≤ 300), `languages` (≤ 6, `/^[a-z]{2,3}$/`), `depth` (0-5), `round` (1-5),
  `excludeUrls` (≤ 60). A request with NONE of them (threads-service today) runs the old pipeline
  byte for byte: one `execute()`, no cache, no thread memory, no `stats`, no new item fields
  (`isEngineRequest`, `ResearchRunState` = identity). Any one of them switches the run to engine mode.
- **Depth budget** `RESEARCH_DEPTH_BUDGETS` (`research-engine.constants.ts`): total queries
  1/2/4/6/10/14 and pages 8/8/8/12/16/20 for depth 0-5 (depth 1 never reads fewer than today's 8). Depth absent = today (1 query, 8 pages);
  extra `queries` without a depth are ignored (trace `search.expansion skipped`).
- **Cost rule.** The PRIMARY query (`searchQuery ?? intent`) runs on every enabled + ACTIVE
  provider (ADR-210). EXPANSION queries (deduped case-insensitively vs the primary and each other,
  capped at budget − 1) run in parallel only on expansion providers: kinds `OLLAMA_WEB`, `SEARXNG`,
  or any provider with `publicConfig.expansion: true` (`false` = never). None → one warning. Every
  adapter call still records one `WEB_SEARCH` unit. `MultiQuerySearchManager` →
  `SearchExecutionService.executeCached` / `executeExpansion`. From `round` 2 on the PRIMARY also
  runs on expansion providers only (`RESEARCH_PRIMARY_EXPANSION_ONLY_FROM_ROUND`), so a paid
  provider answers once per chat turn, not once per round (Google, kind `SERPAPI`, is the one
  exception: ADR-228 below); none enabled → the primary is skipped
  with one warning, trace `search skipped`, `providerSelection` NONE.
- **Fusion weights (ADR-226).** The primary query's hits count double (`RESEARCH_RRF_PRIMARY_WEIGHT`), platform API
  rows 0.6: five encyclopedia rows used to outrank the page that held a lyric.
- **Fusion.** `fuseQueryResults`: reciprocal rank (`K = 60`), dedupe by `canonicalUrlKey`, score
  normalised to best = 1, `query` = first query (primary first) that found the page. Top N per
  depth, max 2 per host, through `runFetchBatch`. Bundle keeps ≤ 20 hits plus every page; a hit
  whose page is in the run is dropped, in BOTH modes since B3 (on the tie the snippet used to win
  and the page that was read and billed was thrown away; the old path did that until B3).
- **Cache rule.** Redis `research:search:v1:<sha256(normalised query|sorted provider ids|maxResults)>`,
  TTL 600 s, engine mode only, primary and expansion. An explicit provider or caller `filters`
  bypass it. A hit = no provider call, no unit, `search:cached` in `toolsUsed`. Only complete answers
  are stored (every provider OK, ≥ 1 result). Redis down/slow (bounded 250 ms: the client queues
  forever) = miss, one warn per process. `POST /research/search` never reads it.
- **`excludeUrls`**: never fetched (pasted or found), their hits dropped. **Content hash**: sha256 of
  lower-cased, whitespace-collapsed text (`contentHashOf`); a page equal to an earlier page is
  dropped and counted in `duplicatesRemoved`.
- **Evidence store.** `research_sources` (`ResearchSourceRepository`): one row per bundle item of
  every completed run (search and crawl, both modes), written fire-and-forget after the run
  (`ResearchEvidenceStoreService.persistInBackground`); a failed write is logged, never fails the
  run. Excerpt ≤ 12,000 chars, `fetchStatus` `OK` only for a page actually read (hit = null,
  thin shell = `THIN`), `discoveredVia` = `ResearchSourceDiscovery`. Retention: rows older than
  `research.sourceRetentionDays` (30 by default, raise-only to 90) deleted at boot and hourly by `ResearchSourceRetentionService` (unref'd timer, cleared on
  destroy, logs `research.sources.swept deleted=<n>`).
- **Jobs share the worker, so a wait is never a loss (ADR-341).** The queue is first come, first served (`DEEP_QUEUE_ORDER`; no plan priority). A page that never started comes back `DEFERRED` (unread again, cap refunded), never `TIMEOUT`; `DeepResearchPacerService.wait` returns the time spent behind other jobs and it is left out of `activeMs`. A new shared gate must keep both rules.
- **Job-run numbers are settings (2026-12-18).** Back-off, give-up, resume, dry-search, plan-retry, page-phase, slice-size, follow-up, job-lifetime, list and source-view numbers are the 13 `research.deepJob.*` keys (`deep-job.settings.ts`), read with the worker limits into `DeepWorkerLimits`. Never put one back in `deep-research.constants.ts`; a constant there needs an `// invariant(<category>): <why>` note and only the admin-row bounds, the request-schema cap and the pool-bound transaction waits qualify.
- **Worker health and browser share.** The worker's heartbeat file is touched only while `DeepJobWorkerManager.isTicking()` (last tick ended without error, within three tick intervals), so a dead job loop turns the container unhealthy. `research.deepWorker.headlessPageSharePercent` starts at 10 (the headless browser is the dearest way to read; 100 = unlimited). Back-pressure slows, never fails: `loadPausePercent` (host load, like the memory pause), `bandwidthKbPerSecPerJob`, `perSiteConcurrency` and `perSiteDelayMs` (`DeepWorkerHostGate`).
- **Fetch tables stay bounded.** `FetchRetentionService` (api/all role only, self-rescheduling unref'd timer) deletes `page_cache`
  rows that expired more than `research.pageCacheRetentionDays` ago (7) and `fetch_jobs` rows started more than
  `research.fetchJobRetentionDays` ago (30, 7 to 90), in batches of `research.fetchRetentionBatchSize` (500), at most
  `research.fetchRetentionMaxRowsPerSweep` (20,000) per table per run, every `research.fetchRetentionIntervalMs` (1 h). No foreign key or relation
  points at either table; the only readers are the user's fetch history and job-by-id (not found once swept) and `FetchService` (serves only
  fresh cache rows). Saved reports and evidence keep their own text copy.
- **Thread memory** (`threadId` set): this user's AND thread's rows from the last 24 h (cap 50).
  (a) A SEARCH fetch target whose page was read OK in the window is served from the stored excerpt:
  no fetch, no `WEB_FETCH`, no `fetch` provenance, `reusedFromRunId` set. Pasted URLs are always
  fetched fresh. (b) At most 3 earlier sources not in the run that share ≥ 2 significant tokens
  (`\p{L}\p{N}\p{M}`, ≥ 3 chars, stopwords out) with the intent (title + query + excerpt head) are
  added at confidence 0.5. Both count in `stats.reusedFromThread`. A failed read = empty memory.
- **Wire.** `bundle.stats` (`ResearchRunStats`): `round`, `queriesRun`, `queries`, `languages`,
  `providersUsed`, `resultsFound`, `pagesRead`, `duplicatesRemoved`, `reusedFromThread`,
  `cachedSearches`. Items gain `query`, `round`, `contentHash`, `reusedFromRunId`. Engine mode
  only. Log: one `research.run: queries= cached= results= pages= dupes= reused= round= depth=
platforms= ms=` line per search run (counts only, never a URL or query text).

## Google in every research run (ADR-228, 2026-11-28)

Owner order: Google is in every search, and read deeper than page 1. Google reaches the pipeline ONLY through the
SERPAPI provider (`engine=google`). Never scrape google.com. Never feed Gemini grounding into the pipeline: grounded
results may only be shown unchanged to the asking user and may not be cached, analysed or used to crawl.

- **Budget by depth** `RESEARCH_GOOGLE_BUDGETS` (`research-engine.constants.ts`, beside the depth budgets), depth 0-5:
  Google queries per run 1/1/2/3/4/6, result pages of the PRIMARY query 1/1/1/2/3/5. Depth absent = depth 0. Each query and
  each page is one paid SerpAPI search (one `WEB_SEARCH` unit): a round-1 run costs `queries + pages - 1` of them
  (1/1/2/4/6/10), a follow-up round 1.
- **Admin override** on the SERPAPI provider's `publicConfig` (DB, no env var): `googleMaxQueriesPerRun` (integer 0-20) and
  `googleMaxPages` (integer 1-10). A valid value REPLACES the table value from depth 3 and only caps it below depth 3 (a
  shallow turn never gets dearer). Invalid values are ignored at run time and refused by the provider DTO
  (`searchProviderPublicConfigSchema`). `0` queries = Google off for engine runs (an explicit pick of the Google provider
  still runs its primary). `publicConfig.expansion` no longer applies to SERPAPI in research runs: the budget is its one control.
- **Engines per row:** `publicConfig.engine` (allow-list `SERPAPI_ENGINES`, default `google`) and `publicConfig.queryParam`; a new
  engine is one entry there with its documented parameters, never Google's by default. Save-time check:
  `assertSerpApiEngineConfig`. A row without them must keep sending the exact old request (characterization spec).
  Set it with `PATCH /research/search-providers/:id` (the admin UI has no field for it); a PATCH replaces `publicConfig` whole,
  so send the keys it already has too.
- **Round 1:** the primary on every provider (ADR-210; SerpAPI answers page 1), the best expansion queries up to the budget
  (a query in another script than the primary first, then the order given: `pickGoogleExpansions`; script = Unicode letters,
  two languages in one script are not told apart) and primary pages 2..N (SerpAPI `start` 10, 20, ...) in parallel.
  A Google query runs on the expansion providers plus Google (`executeExpansion` with a `GoogleRoute`); a query outside the
  budget, and every site search, runs on expansion providers only.
- **Round >= 2:** Google answers the round's primary, ONE call; no expansions, no pages. Every other paid provider keeps the
  cost rule exactly (the round-1 primary only).
- **Pages** (`SearchExecutionService.executeGooglePage`): Google alone, `maxResults` 10, `start` from `PagedSearchDto` (the
  public `ExecuteSearchDto` has no `start`). A failed page is one warning (`Google results page N could not be read: ...`); a
  skipped (breaker open) or empty page says nothing; no page ever fails the run. Fusion: the primary and its pages share one
  `group` (a URL counts once, at its first rank) and a page's ranks are offset by `start` (`QueryResultSet.group`, `rankOffset`).
- **`hl`:** `filters.language` matching `/^[a-z]{2,3}$/` is sent as SerpAPI `hl` (`zh` becomes `zh-cn`, `he` becomes `iw`:
  `SERPAPI_HL_ALIASES`). The cache key already carries the language (`|lang=`) and now the page (`|start=<n>`), so pages
  and languages never collide; a real call records one unit, a cache hit none.
- **Breaker:** the all-provider primary is unchanged. A budget-added Google call (expansion, follow-up primary, page) is not
  made while Google's breaker is open and nothing else would be asked ("never skip everyone" is for the primary).
- **Log:** one `google: queries=<n> pages=<n> results=<n> depth=<d|none> round=<r>` line per search run (old-shape runs
  too), counts only, never a query. `POST /research/search` and old-shape runs still call every enabled provider once.
- `fetchTopN` stays 16/20 at depth 4/5: the fetch phase is capped at 30 s for 6 pages at a time. Depth 4-5 reach a run
  only through the plan bounds of ADR-248.

## Provider kinds catalogue (2026-12-17)

- One place describes a provider kind: `modules/search/constants/provider-kinds.catalogue.ts`. A new kind adds an entry there (and its
  adapter), never a map elsewhere; the frontend reads `GET /research/search-providers/kinds` (+ `/details` for admins).
- AUTO ranking: `providerScore` (`publicConfig.score`, `fetchExtractScore`, else the catalogue default). Do not add score maps.
- `isGoogleProvider(provider)` takes the row: SERPAPI on the Google engine only. Any code that treats "SERPAPI" as Google must use it.

## Platform registry (research engine B3, 2026-11-28)

Plan: `docs/implementation/autonomous-research-engine-plan.md` §4 B3. Module `src/modules/platforms/`.

- **Table `research_platforms`** (`ResearchPlatform`): `slug` (unique, `^[a-z0-9-]{2,40}$`), `name`,
  `category` (`PlatformCategory`: NEWS, ACADEMIC, TECHNICAL, SOCIAL, VIDEO, FORUM, OFFICIAL, REFERENCE,
  COMMERCE), `accessMethod` (`SITE_SEARCH` | `OFFICIAL_API`), `apiKind` (`PlatformApiKind`, required for
  OFFICIAL_API, null for SITE_SEARCH), `domains`, `languages` (empty = any), `enabled`, `priority`
  (lower first), `maxResults` (5), `timeoutMs` (8000), `notes`. No secret in any row.
- **Seed** (`PLATFORM_SEED`, 45 rows): 17 official APIs (OpenAlex, Semantic Scholar, arXiv, PubMed, Crossref,
  Stack Overflow, GitHub, Hacker News, Wikipedia, Bluesky, 3 Mastodon instances, 4 Lemmy instances) + 28 site searches (Telegram, Reddit, Quora, X, LinkedIn, Medium,
  Facebook, Instagram, YouTube, TikTok, Reuters, AP, BBC, Guardian, Al Jazeera, Bloomberg, Nature,
  ScienceDirect, MDN, dev.to, npm, PyPI, WHO, CDC, GOV.UK, europa.eu, Amazon, Product Hunt).
  `ResearchPlatformBootstrapService` creates missing slugs only (`createMany skipDuplicates`): an
  admin's edit is never overwritten. A deleted seed row comes back at the next boot; disable it instead.
- **Admin** `GET/POST /research/platforms`, `GET/PATCH/DELETE /research/platforms/:id`,
  `POST /research/platforms/:id/test` (`{query?}` → `{slug, ok, count, latencyMs, errorCode}`): admin role
  - `RESEARCH_PROVIDERS_MANAGE`. The service re-checks the merged row shape on PATCH. The test of an API
    platform records no unit (like a provider health check); the test of a site platform runs
    `site:<domain> <query>` on the expansion providers (normal units) and counts on-domain hits only.
- **Adapters** (`adapters/*.adapter.ts`, one per `PlatformApiKind`, `PlatformApiAdapterFactory`): every
  request goes through `platformApiGet`: https only, host on `PLATFORM_API_FIXED_HOSTS` (or
  `<2-3 letters>.wikipedia.org`, language validated first), shared SSRF guard, refused BEFORE the
  metering hook and before any request; redirects hop by hop (`followRedirectsSafely`, each hop
  allow-listed, DNS-pinned); one deadline per call (`timeoutMs`); body ≤ 1 MiB; `User-Agent:
ClawAI-ResearchBot/1.0`, no key, no contact email. Parsers are pure (`parse`), skip malformed fields,
  strip markup (`plainTextOf`, linear, bounded); arXiv Atom is scanned with `indexOf` only.
  `PlatformSearchService` stamps results `providerKind: PLATFORM:<slug>` + `platform` + `platformCategory`,
  never rejects (`classifyPlatformError`: refused host = `UNSAFE_URL`, else like a search failure), logs one
  `research.platform slug= ok= count= ms= code=` debug line per call (never the query).
- **Cost.** Each API network request holds one `WEB_SEARCH` unit through `ResearchUsageService` (PubMed
  = 2: esearch + esummary), consumed only when the call answered. Site searches are expansion queries: expansion providers only.
- **Engine rule.** Only when `depth >= 2` AND the DTO's `platforms` (≤ 6 categories) is non-empty; anything
  else is B2 byte for byte (no registry read). `platforms` alone never switches a request into engine mode.
  One registry read (`findEnabled`), then `planPlatformRun`: asked categories, enabled, language-compatible,
  priority order. Official APIs ≤ 6 (none when an explicit `searchProviderId` is set: the user picked one
  source), the PRIMARY query, in parallel with the searches; Wikipedia once per requested language
  (else `en`), ≤ 3. Site searches ≤ 4, `site:<first domain> <primary>`, sharing the depth budget:
  `splitQueryBudget` gives them at most half the extra queries (rounded up) unless expansions leave more.
  Everything goes into the same RRF pool. An API hit keeps its own platform; any other item whose host
  ends with a platform domain on a label boundary is tagged (fused hits, fetched pages, pasted links).
- **Languages.** Exactly one requested language = the query language: it goes into the search filters as
  `language` (only SearXNG's adapter already reads it; no adapter changed) and into the cache key as
  `|lang=<code>` (no language = the B2 key). `stats.languages` on a platform run = Wikipedia editions that
  answered + the query language when a language-aware provider answered; otherwise the requested list.
- **Wire (additive).** Items: `platform`, `platformCategory`; `providerKind` `PLATFORM:<slug>` for API hits.
  `bundle.stats.platforms` (platform runs only) = slugs that returned ≥ 1 result (an API with hits, a site
  search with an ON-domain hit). A failed API = one warning naming it; trace `platforms`.
- **Policy.** Public APIs and public pages only, reached through their API or the search engines. No login,
  no captcha or paywall bypass; a fetched page still goes through `FetchService` (robots, SSRF, domain
  policy). Add a site platform by adding a row (admin or seed); a new API = an adapter + a
  `PlatformApiKind` value + its host on `PLATFORM_API_FIXED_HOSTS`.

- **Open social search (2026-12-18).** `BLUESKY_SEARCH` (`api.bsky.app` searchPosts; `public.api.bsky.app` answers 403 to it),
  `MASTODON_TAG` (public hashtag timeline: free-text status search needs a token) and `LEMMY_SEARCH` (`/api/v3/search`, public).
  Each Mastodon and Lemmy instance is a ROW: the first domain is the instance, `platformApiGet` gets it as `instanceHost` (bare
  public domain, https, no port, redirects stay on it, SSRF guard and DNS pin still apply); never a fixed-list entry. Telegram is a
  `telegram` SITE_SEARCH row (`site:t.me`); no login and no Bot API. Existing rows are never rewritten; the seeder inserts the new
  slugs. Limits are the row's `maxResults` and `timeoutMs`; the `enabled` flag is the admin switch; a failed call is `ok:false`.
  The rows are JOB-ONLY: `PlatformSearchService.loadEnabled` (chat run's read) filters `isJobOnlyPlatform`; a job's academic round adds `openSocialPlatformsOf` (max 4, typed SOCIAL/FORUM). Lemmy post reader: `platform-content/adapters/social-lemmy.adapters.ts`. Detail and measured limits: service guide update 2026-12-18.

## Keyword queries (ADR-225)

- GitHub and Stack Overflow match every word, so their adapters send `toKeywordQuery(query)` (first 4 keywords,
  filler and bare years dropped). A new API with the same behaviour uses it too.

## Source catalogue (2026-12-17)

Module `src/modules/catalog/`. Skill: `skills/add-a-source-to-the-research-catalog.md`.

- **Tables** `research_catalog_sources` (one row per domain, countries and languages arrays, type, ownership label with
  its source, feed, last verdict, counters, `enabled`, `isSystem`) and `research_catalog_probes` (one row per probe request).
- **Seeder** `CatalogSeedBootstrapService` (boot, idempotent): inserts the domains of `CATALOG_SEED_LINES` that are missing,
  `isSystem: true`, no verdict, label UNKNOWN. It never updates a row. A failure only warns. A seeded row is disabled, never
  deleted. Seed data is unverified beyond DNS; probes give the verdicts.
  **Switch-off** (`CATALOG_SEED_SWITCHED_OFF`, 36 domains: 13 hijacked, parked, gambling or for sale, 23 with no address, found by the
  2026-12-17 home-page scan; a name is dead only when apex and `www.` are NXDOMAIN at two independent DNS services): at boot
  `switchOffUntouchedSeeded` runs one `updateMany` on `isSystem = true AND enabled = true AND updatedBy IS NULL`. Every admin edit,
  enable or disable sets `updatedBy`, so an edited row, a row an admin switched back on and an admin's own row never match; nothing is
  deleted or rewritten besides `enabled`. The second boot matches nothing. Countries added after a home-page check live in
  `catalog-seed-additions.constants.ts` (confirmed only; doubtful ones are not seeded). Wave files of 2026-12-18 (`catalog-seed-countries-wave-2/3`, `catalog-seed-world-platforms`) came from public directories, were each resolved and answered on the real fetch path first, and were then probed (3,529 sites, report in `scripts/qa/deep-research-catalog/reports`). `catalog-seed-countries-wave-4` (65 official, university and broadcaster sites) lifted the 16 smallest states to 10 or more. The doubtful and DEAD rows were re-probed from the production host (`scripts/qa/deep-research-catalog/prod-host-probe.sh`, report `2026-12-18-probe-wave-prod.md`); 9 more domains are on `catalog-seed-switched-off.constants.ts` (45 in all). Counts: `context/deep-research-coverage.md`.
- **Readers** (`CatalogReaderManager`) go only through `CatalogFetcherService` -> `FetchService` (robots, SSRF, size cap):
  saved feed, page feed discovery, WordPress REST, Discourse JSON, news and plain sitemaps, guessed feed paths, JSON-LD,
  oEmbed (the page's own endpoint, same site only, title/author/text, never the html), ActivityPub, AT Protocol. XML passes `isXmlSafeToRead` first (no entity or DOCTYPE subset, depth limit).
- **Admin** `research/catalog/sources` (list, get, probes, create, import, patch, delete, `:id/probe`): admin role plus
  `RESEARCH_PROVIDERS_MANAGE`; audit lines carry field names only. Import takes JSON, but the content is cleared by file-service's scan before it is read (rule 73; 422 not clean, 503 scanner down, 413 over 15 MB).
- **Probe runs, nightly probe, block list** (2026-12-18): tables `research_catalog_probe_runs` (one active run, a lease, progress counts, unique `dayKey` for the nightly) and `research_blocked_domains`. `CatalogProbeRunService` is ticked by the deep job worker (never the api role), reads each site through the normal probe on the job budget (no allowance used), at `research.catalog.probeRun.*` pace; nightly is `research.catalog.probeNightly.*`, off by default. Routes `research/catalog/probe-runs` and `research/reading-blocks` (admin + `RESEARCH_PROVIDERS_MANAGE`). A block is checked in `evaluateDomainPolicy` (domain and subdomains; a trailing root dot is the same host), refreshed every 30 s per process, switches off catalogue rows and purges cached pages. Import accepts `dryRun` (same scan, writes and audits nothing). The worker writes a Redis beat each tick; `/health` reports it as `services.deepWorker`.
- **Internal API for other slices** (service token): `GET internal/research/catalog/sources?countries=&languages=&types=` and
  `GET internal/research/catalog/candidates` (feed items become discovery candidates, `discoveredVia: CATALOG_FEED`).
  In code: `CatalogQueryService` (exported by `CatalogModule`).
- **Settings** (registry, group "Source catalogue"): `research.catalog.feedMaxItems`, `readerMaxChars`, `readerMaxAttempts`,
  `sourcesPerRequestMax`, `candidatesPerSource`.

## Key Environment Variables

- `RESEARCH_DATABASE_URL`, `RESEARCH_PORT` (default 4016)
- `FILE_SERVICE_URL` (default `https://file-service:4006`; speech to text of linked media, ADR-251)
- `REDIS_URL`, `RABBITMQ_URL`
- `JWT_SECRET`, `ENCRYPTION_KEY` (shared 64-char hex)

No per-provider env keys — secrets are stored encrypted in `search_providers.encryptedSecret`.

The service refuses to start without `RESEARCH_DATABASE_URL`, `REDIS_URL`, `RABBITMQ_URL`, `JWT_SECRET` and `ENCRYPTION_KEY`.
Unit tests do not need them in the shell: a spec that reaches `AppConfig` mocks it (`media-download.service.spec.ts`).

## Docker Rebuild

```bash
docker stop claw-research-service
docker rm claw-research-service
docker rmi claw-research-service
./scripts/claw.sh service:rebuild research-service
```

## API (Phase 1)

| Method | Path                                                 | Notes                                                          |
| ------ | ---------------------------------------------------- | -------------------------------------------------------------- |
| GET    | `/api/v1/research/search-providers`                  | Admin-only (Q6). List configured providers                     |
| GET    | `/api/v1/research/search-providers/choices`          | Research users: id, name, kind of askable rows                 |
| GET    | `/api/v1/research/search-provider-templates`         | Admin-only. Vendor templates (with `enabled`, engine overlays) |
| GET    | `/api/v1/research/search-provider-templates/:id`     | Admin-only. One template with its config                       |
| PATCH  | `/api/v1/research/search-provider-templates/:id`     | Admin-only, audited. Edit or switch a template off or on       |
| POST   | `/api/v1/research/search-providers/from-template`    | Admin-only. Create from a template, 409 on a name clash        |
| POST   | `/api/v1/research/search-providers/vendor-key`       | Admin-only. One key for every row of a vendor, replies a count |
| POST   | `/api/v1/research/search-providers/:id/duplicate`    | Admin-only. Server copies the key                              |
| GET    | `/api/v1/research/search-providers/:id/usage`        | Admin-only. What else uses the row                             |
| POST   | `/api/v1/research/search-providers/:id/archive`      | Admin-only. Frees the name, keeps run history                  |
| POST   | `/api/v1/research/search-providers/:id/clear-credit` | Admin-only. Clears out-of-credit                               |
| POST   | `/api/v1/research/search-providers`                  | Admin-only. Encrypts secret                                    |
| GET    | `/api/v1/research/search-providers/:id`              |                                                                |
| PATCH  | `/api/v1/research/search-providers/:id`              | Admin-only                                                     |
| DELETE | `/api/v1/research/search-providers/:id`              | Admin-only                                                     |
| POST   | `/api/v1/research/search-providers/:id/test`         | Admin-only. Updates status                                     |
| POST   | `/api/v1/research/search`                            | Execute a search run                                           |
| GET    | `/api/v1/research/search/runs`                       | Current user's runs                                            |
| GET    | `/api/v1/research/search/runs/:id`                   | Single run                                                     |
| GET    | `/api/v1/research/fetch-strategies`                  | Admin-only. Escalation-layer status (ADR-121)                  |
| PATCH  | `/api/v1/research/fetch-strategies/:kind`            | Admin-only. Enable/tune a strategy                             |
| GET    | `/api/v1/research/platforms[/:id]`                   | Admin. Platform registry (B3)                                  |
| POST   | `/api/v1/research/platforms`                         | Admin. 409 on a taken slug                                     |
| PATCH  | `/api/v1/research/platforms/:id`                     | Admin. Merged shape re-checked                                 |
| DELETE | `/api/v1/research/platforms/:id`                     | Admin. A seed slug returns at boot                             |
| POST   | `/api/v1/research/platforms/:id/test`                | Admin. Sample query: count, latency, code                      |

## Runtime crawl (ADR-150, 2026-10-02)

User-scoped crawl and single-page extract for runtime clients (the coding agent), in
`src/modules/runtime-crawl/`. Plan-gated (`ResearchAccessGuard`: `allowResearchMode`, before any pipe or row),
owner-scoped (foreign id = 404), capped by the DB singleton `runtime_crawl_configs` (no env var), metered by the
existing `FetchService` `WEB_FETCH` hold. Never fetches on its own: it calls `SiteCrawlManager.crawl` and
`FetchService.fetchPage`. Owned tables: `RuntimeCrawlRun`, `RuntimeCrawlPage`, `RuntimeCrawlConfig`.

| Method    | Path                                    | Notes                             |
| --------- | --------------------------------------- | --------------------------------- |
| POST      | `/api/v1/research/crawl/runs`           | `profile` crawl or extract. 202   |
| GET       | `/api/v1/research/crawl/runs[/:id]`     | Owner only                        |
| GET       | `/api/v1/research/crawl/runs/:id/pages` | Cursor paging (`after`, `limit`)  |
| GET/PATCH | `/api/v1/research/runtime-crawl/config` | Admin-only limits and kill switch |

Do not add a second fetch path here, and do not widen `/research/runs` instead (rule 50 item 6).

Future phases add: `/research/fetch`, `/research/evidence`, `/research/workflows`, `/research/runs` (research run, not just search).

## Rules That Apply (per root CLAUDE.md)

- No `any`, no `!`, no `eslint-disable`, no `console.log`.
- All DTOs validated with Zod.
- Controllers: 3-line methods, no try/catch, no throw.
- Services: ≤ 30 lines per method, extract helpers.
- Managers: ≤ 80 lines per method, complexity ≤ 15.
- Repositories: pure data access, no throw.
- No inline types/enums/constants in logic files.
- Every third-party library wrapped in `src/common/utilities/<name>.utility.ts`.
- Secrets never echoed in API responses (`SanitizedSearchProvider` strips `encryptedSecret`).

## Sidecar health in /health (ADR-121 addendum, 2026-09-25)

- `/api/v1/health` = `ResearchHealthService` → `SidecarHealthService.report()`:
  `services.crawl4ai|flaresolverr|firecrawl` = `up`/`down`/`disabled`, read from
  `fetch_strategy_configs` (disabled rows are never probed). Probe routes and
  timeout live in `SIDECAR_HEALTH_PROBES` / `SIDECAR_HEALTH_TIMEOUT_MS` (2 s);
  15 s cache. health-service reads these exact keys and values (contract specs
  on both sides) — renaming one breaks its status-page row.
- A down sidecar makes `status: 'degraded'`, never an error: keep HTTP 200.
- Firecrawl `/v2/scrape` is asked for `rawHtml` only. `markdown` runs on its single API process and froze it for 17 minutes on
  one 17 MB sitemap (2026-12-22); its healthcheck now kills a frozen API after six misses.
- A new sidecar strategy: add it to `SIDECAR_HEALTH_PROBES` here AND to
  health-service `DEPENDENCY_PROBES` + `COMPONENT_MEMBERS` + the frontend
  `StatusComponent` + 13 locales.

## A warning is a fixed, host-free sentence, never raw error text (2026-12-03)

Warnings, run and job `errorMessage`s and trace details are stored, returned to users and printed by chat outside the
untrusted fence. Production showed a Prisma error and a JavaScript `TypeError` there.

- Anything stored or returned uses `describeFetchFailure(error)` (`common/utilities/describe-fetch-failure.utility.ts`):
  one of the sentences in `common/constants/failure-sentence.constants.ts` ("The server answered HTTP 404.", "It could
  not be reached.", "It did not answer in time.", ..., else "It could not be processed."), or the error code of a
  `BusinessException` that carries no reason. Only `PLAN_FEATURE_DISABLED` and `SEARCH_FAILED` reasons pass through,
  because this service writes them from fixed text. Never add a code there whose reason can hold outside text.
- LOGS use `describeErrorForLog(error)` (the raw reason). Never put its result into a warning, row or response.
- A provider failure warning is `Provider <name> failed: <sentence>`. Never read `.message` off a caught error for a
  user (rule 41: every failed web step is still SAID, with its HTTP status).
- A health check's `errorMessage` / `validationError` is fixed too: `testConnection` maps it
  (`safeProviderValidationError`) and `sanitizeProvider` maps old rows. The provider list is readable by every user
  with `RESEARCH_USE`.
- **Old rows are mapped at read time** (`common/utilities/stored-failure-text.utility.ts`): research runs, search runs,
  fetch jobs. A new route that returns a stored `errorMessage`, warning or trace goes through it. A new FIXED sentence
  that follows `Fetch failed for <url>: ` (or a similar prefix) goes into `STORED_FIXED_REASONS`, or it is replaced.
- **Firecrawl `/v2/search` answers `data: { web: [...] }`**, not a list (`firecrawlRows`).
- **Every search adapter reads its answer through `readProviderRows`** (`search/utilities/provider-reply.utility.ts`)
  with an envelope and a row schema in `search/schemas/provider-reply.schema.ts`. Never `as` a provider's JSON, and never
  `response.json()` or `.text()`: `readReplyBody` / `readReplyText` stop at `SEARCH_REPLY_MAX_BYTES` (8 MiB). A new
  provider gets a case in `search-adapter-reply-shape.spec.ts`.
- **Breaker cool-down:** 30 s; 15 minutes after a quota refusal (`breakerCooldownOf`: 402, or 429 again on the retry).

- **Embedded-data scans are linear and capped** (security review 2026-11-23): script blocks and React Router stream chunks are found with `indexOf`, never a lazy regex over the raw page; input is capped at 5,000,000 chars and 500 script blocks (`embedded-content.constants.ts`).

## Fetched pages are hostile input (2026-11-29)

One page could stop this service for minutes: patterns like `<meta\b[^>]*>` and lazy element bodies
rescanned the page from every unclosed tag, and 5,000 nested tags held Readability for two minutes
before it crashed.

- Read tags and elements only with `common/utilities/html-scan.utility.ts` (`stripTags`, `openTags`,
  `elementBlocks`, `removeBlocks`), openers and closers as constants. Never a lazy element regex.
- **End tags are read as a browser reads them (2026-11-29).** A closer finds only where the end tag
  starts, `/<\/script(?=[\t\n\f\r />])/gi`, and `elementBlocks` ends it at the next `>` (indexOf; no
  `>` = unclosed). So `</script >`, `</script x>` and `</loc >` close their element. Never write
  `<\/name\b[^>]*>` (quadratic when the `>` never comes). A spec oracle must accept `</script >` too:
  CodeQL `js/bad-tag-filter` fails CI on one that does not (6568cc180).
- **Other web text is linear too.** Trailing trims use `trimTrailing` (`common/utilities/trim-trailing.utility.ts`),
  never `/\/+$/` or `/[.-]+$/u` (11 s at 200,000 characters); fixed `open…close` pairs use `lazySpans`
  (`lazy-span.utility.ts`: the Bing RSS fallback); the DuckDuckGo fallback page is read by `duckDuckGoResults`
  (`modules/search/utilities/duckduckgo-html.utility.ts`, the old pattern was cubic: 52 s at 64 KB). Both
  `canonicalUrlKey`s are linear (the search one filtered tracking parameters with one delete per name: 21 s for
  20,000 of them). Each replacement has a parity spec against the old pattern on small generated inputs.
- Readability runs only on pages with at most `READABILITY_MAX_TAG_OPENERS` "<", nested at most
  `READABILITY_MAX_DEPTH` deep with at most `READABILITY_MAX_ELEMENTS` elements; others keep the
  plain text. Addresses over `HTML_MAX_URL_CHARS` are dropped.
- Every new parser of fetched content gets a case in `hostile-page-extraction.spec.ts` or
  `hostile-parsers.spec.ts` (400 KB, under 1 s, never ending with the closing tag).
  `html-scan.utility.spec.ts` proves the scans match reference patterns (end tags with spaces and
  attributes included) on random pages.

## No write carries a NUL into the database (2026-12-03)

PostgreSQL text and jsonb cannot hold a NUL character (0x00). A fetched PDF or page, a provider snippet, a decoded `&#0;`
or a user's own request can carry one, and the write then fails. Every repository that stores such text cleans its
write argument with `withoutNulDeep` / `withoutNul` (`common/utilities/without-nul.utility.ts`, linear, same value back
when clean): page cache, fetch job, search run, research run, source, claim, runtime-crawl run and page, deep-research
job and source, media transcript. A new repository write of outside text does the same and gets a row in
`modules/research/repositories/__tests__/nul-safe-writes.spec.ts`.

## Country-targeted Google searches (2026-11-29)

`filters.country` (`SERPAPI_COUNTRY_PATTERN`, two lower-case letters) is sent as SerpAPI `gl`, beside `hl` from
`filters.language`. thread-generation-service sends both for its local-language queries. Brave sends the same code as
`country` when it is in `BRAVE_SEARCH_COUNTRIES` (the 36 codes of the `country` enum in Brave's own MCP server;
Brave's API page names no list; Greece and Egypt are not in it); any other code, or none, keeps `us`, so a
country Brave does not serve never turns a Brave search into an error. Brave's `search_lang` stays `en`.

## Brave is asked for page passages (2026-12-30)

`BraveAdapter` calls `GET /res/v1/llm/context` (same plan and price as web search, $5 per 1,000) unless the row's
`publicConfig.llmContext` is `false`, which keeps `/res/v1/web/search`. Each hit's passages become `pageText`
(cut to `PROVIDER_PAGE_TEXT_MAX_CHARS`) and their first 1,200 characters the snippet; the date comes from
`sources[url].age`. Token budgets: `research.search.braveContextMaxTokens` (16384) and
`braveContextMaxTokensPerUrl` (4096). Brave's passages reach sites our fetcher may not open (Reddit, X, LinkedIn,
Quora refuse the bot in robots.txt): there the text is a search excerpt, never counted as a page read.
A Brave row needs a stored price (row `costMicroUsdPerCall` 5000, or `unitCosts.search.BRAVE`), or the job and
plan money caps count it as nothing.

## Fetch job list has no page text (2026-11-29, rules/07 item 9)

`FetchJobRepository.listByUser` omits `content`; `GET /research/fetch/jobs/:id` still returns it.

## Pinned requests and the egress proxy (ADR-245, 2026-12-01)

- `pinnedFetch` sends through the shared `sendPinnedRequest` (`agent: false`). Node's default agent reused a pooled
  socket without calling the pinned `lookup`: never pass a pinned lookup to `http.request` without `agent: false`.
- impit (`ImpersonatingHttpClient`) resolves names itself, so it goes through the one loopback proxy
  (`common/utilities/research-egress-proxy.utility.ts`), which resolves, checks and pins every connection (redirect
  hops included). Never construct impit without `proxyUrl`. `RESEARCH_DOMAIN_ALLOWLIST` hosts may be private there;
  metadata never.
- **Chromium is not in this container (2026-12-12, ADR-292, closes TD-047).** `HeadlessFetchAdapter` only
  `chromium.connect`s to `HEADLESS_BROWSER_ENDPOINT` (`ws://research-browser:3300/browser`); the `research-browser`
  container (same image, `node dist/browser-server.main.js`, `src/browser-server.main.ts`) runs `chromium.launchServer`,
  holds no secret and sits on an internal network whose only exit is `scraper-egress`. **Never launch Chromium in this
  process again** (a socket opened by code inside the browser would then use this container's network), never put a
  secret, `env_file` or published port on `research-browser`, and never read `AppConfig` in `browser-server.main.ts`.
  Launch options live in `buildHeadlessLaunchOptions` (proxy with an empty bypass, `--host-resolver-rules=MAP *
~NOTFOUND, EXCLUDE <proxy host>`, WebRTC non-proxied UDP off). The headless tier reads public hosts on ports 80 and
  443 only; `assertDestinationAllowed` always runs with `allowPrivate: false` (an allowlisted private host reaches the
  built-in tiers only). A change to this container's networks fails `tools/__tests__/egress-isolation-network.test.mjs`.
- **Chromium is restarted, never left to grow (2026-12-18).** `HeadlessFetchAdapter` closes context and page in a bounded
  `finally` on every path, closes site-opened popups, and after `research.headless.recycleAfterPages` pages (or
  `research.headless.recycleRssMb`) drains and calls the container's control port 3301; `HeadlessBrowserSupervisor` in
  `browser-server.main.ts` restarts Chromium. The container still reads no settings: the numbers live here. Never publish
  3301, never give it a secret, never let a page URL or a request choose what it restarts.
- **The sidecars (Crawl4AI, FlareSolverr, Firecrawl) fetch from their own containers: nothing here can pin that.** What
  research-service does (ADR-245 amendment, 2026-12-03): the page URL is judged (syntax, every resolved answer) before
  it is handed over; the sidecar's address is the constant `SIDECAR_DEFAULT_BASE_URL`, whatever a config row says
  (`resolveSidecarBaseUrl`, same origin only: a row naming another host used to receive every URL and Crawl4AI's token);
  the token goes to Crawl4AI's own address only; the reply is capped (8 MiB) and bounded by the caller's deadline; the
  final URL is judged again. Never call `resolveStrategyBaseUrl` for a sidecar and never add a sidecar field that takes
  an address. These are early refusals: the containment is the network (ADR-121 amendment 2026-12-10). The sidecars have
  no route out except `scraper-egress`, which refuses private addresses on every hop. Since 2026-12-12 each sidecar is on
  its own internal network (`scraper-crawl4ai`, `scraper-flaresolverr`, `scraper-firecrawl`), shared with
  research-service and `scraper-egress` only. A new sidecar gets its own network with the proxy setting, or
  `tools/__tests__/egress-isolation-network.test.mjs` fails.
  Tests: `sidecar-egress-guard.spec.ts`, `delegated-fetch-dns-guard.spec.ts`.

## Validation, captions and the frontier (research engine B5+B6, ADR-243, 2026-12-01)

- `modules/validation/` utilities are pure, deterministic and bounded; the one model step is ADR-252 (below). `ResearchManager.validate` calls
  `withValidation` on every search-family bundle (old-shape runs too; never `SITE_CRAWL`); a throw leaves the bundle
  unvalidated. Everything it adds is additive: `bundle.validation`, `items[].credibility`, `items[].syndicationOf`,
  `stats.independentSources|syndicatedCopies|claimsEvaluated|disagreements`, copies moved after originals.
- **`warnings` lines from validation hold fixed text, checked host names, numbers and unit codes only.** Chat prints
  warnings OUTSIDE the `web_source` fence: page text there would be an injection.
- **A claim status is about the figure, never about the truth of the statement.** Denial or myth wording on the same
  figure caps it to `UNVERIFIED`. Disagreement needs one figure per unit per side, within 3×, no bound wording
  ("less than"), no differing month or year. Change a rule only with a test made from a real wrong verdict
  (`validate-evidence.utility.spec.ts`, "claim rules learned from live runs").
- Quotes are compared on `readableText` (markdown links read as their text) after `normaliseText`.
- Claims and edges: `research_claims`, `research_claim_evidence` (swept at 30 days with sources);
  `research_sources` gains `sourceClass`, `credibilityScore`, `syndicationCluster`.
- `POST /internal/research/citations/verify` (`ServiceTokenGuard`, owner-scoped, 404 otherwise, ≤ 50 citations,
  quote ≤ 600). Stored evidence only, no fetch.
- Counter query (`withContradictionQuery`): inside the depth budget, free slot from depth 2, last slot from depth 3.
- Captions (`attachCaptions`, engine, depth ≥ 2): only a `<track>` VTT/SRT a read page publishes, ≤ 2 per run,
  `FetchPurpose.MACHINE_READABLE` through `FetchService`; `CAPTION_REFUSED_HOSTS` and `/api/timedtext` are never asked.
  Speech-to-text never runs on media research found: only ADR-251 below, for media the user linked.
- Frontier (`pickFrontier`, engine, depth ≥ 3): a quarter of `fetchTopN`, read second (same total budget). Links
  that act on GET, carry tokens or credentials, or lead to social/video/shop/forum sites are never followed; one page
  per site; `discoveredFrom` is stored as `discoveredVia: FRONTIER`.
- **All page work stays inside the one 30 s page phase.** chat-service waits search + 30 s and drops a run that takes
  longer. With a frontier the first wave gets 22 s (`FRONTIER_RESERVED_MS`); the frontier and captions get only what is
  left (skipped under 2 s). Any new page phase goes inside the same bound, with a case in
  `research-validation.manager.spec.ts`.
- Captions are up to 2 `WEB_FETCH` units on top of the depth's page budget.

## Speech to text for media the user linked (ADR-251, B6)

`modules/media/`. [Guide](../../docs/04-backend/service-guide-research.md#speech-to-text-for-linked-media-adr-251).

- **Only the user's own media.** A link is transcribed only when it is in `userMediaUrls` (chat fills it from the
  user's own message) AND written in `intent` AND a direct media file. Never fill that field from a model, a planner,
  a search hit or a page link. No field = no transcription.
- **The platform pays.** No user charge on this path. Allowance: `research_plan_limits.monthlyMediaMinutes`
  (Free 20, Starter 30, Plus 50, Pro 80, Team 110, Scale 140: owner decision 2026-12-02), switch
  `research_governance_config.mediaTranscriptionEnabled`. Fail closed on an unreadable plan.
- Hard caps are constants (`media-speech.constants.ts`): 1 file per run, 20 MB, 10 min, $0.15 per file, $1 per day
  platform-wide. The download is one `WEB_FETCH` unit.
- **Download only through `MediaDownloadService`**: pinned, hop by hop, refused sites + domain policy + robots + SSRF
  before each request. Never give it the page fetch chain's evasion tiers. `SPEECH_REFUSED_HOSTS` only grows.
- The run waits until 3 s before the 52 s work deadline (crawl: 150 s). It never waits longer; the job finishes,
  is booked and is cached per user for 1 h.
- file-service transcribes (`POST /internal/files/transcribe-media`). research-service books its cost once:
  `ResearchSpendService.recordMedia` + a `research_media_transcriptions` row (no URL, no text).
- Warnings hold fixed text, the host name and numbers only.
- **Scan refusals of file-service (ADR-262).** `transcribe-media` scans the bytes before ffmpeg and answers
  `200 REFUSED`: reason `REJECTED` (infected or blocked) maps to `SpeechRefusal.SAFETY_BLOCKED`, a fixed "blocked by
  the safety check" note that never names a signature, link or file; `SCANNER_UNAVAILABLE` maps to a fixed "try again
  later" note and is in `SPEECH_TRANSIENT_REFUSALS`, so `writeCache` never stores it (a verdict is cached 10 min, an
  outage is not). Both book 0 seconds and $0. Notes are fixed English server strings (chat prints warnings): no locale
  keys. Never put the scanner's `reason` text or a signature into a note or log.

## Claims without figures and other languages (ADR-252, 2026-12-01)

[ADR-252](../../docs/13-adr/adr-252-claims-without-figures-are-compared-by-a-bounded-model.md),
[guide](../../docs/04-backend/service-guide-research.md#update-2026-12-01---claims-without-figures-and-other-languages-adr-252).
This replaces "no model, no network" above for one step only: `ClaimModelAssessmentManager.compare`, before
`withValidation`. Off until the `RESEARCH_VALIDATION` assistant role has a model.

- **The model only names sentence ids and `SAME`/`OPPOSITE`.** Never let its text reach a claim, warning or log.
- **Code may only refuse a pair** (`codeAllowsPair`); never add a code path that creates or strengthens one.
- **A model-matched claim is never `VERIFIED` or `CONTRADICTED`** (`modelCappedStatus`); two sources are partially
  supported. Only direct pairs are evidence.
- **Web text stays between the nonce markers of `claim-model-prompt.utility.ts`;** the system text is fixed. A source
  that talks to a model is never sent. A new injection wording goes into `INJECTION_PATTERNS`
  (`packages/shared-utilities/src/prompt-injection/`, shared with chat-service) with a hostile case AND an ordinary-text case in `injection-languages.spec.ts`;
  `CLAIM_MODEL_ADDRESSED_PATTERNS` is only for claim comparison. Every site language has an override entry.
- **Flagged web text never reaches a chat model** (2026-12-30): `buildEvidenceBundle` sends an empty snippet
  (`instructionsWithheld`), and the `web_fetch` route sends a fixed notice. The link stays. `/research/search` and
  `/research/fetch` do the same when asked with `forModel` (chat's gateway always asks); the runtime crawl stores the
  notice. A new route that hands web text to a model filters it too.
- **Deep research has its own list** (`DEEP_PAGE_ADDRESSED_PATTERNS`); the claim list is stricter on purpose.
- **Cost:** worst case held on the run's ledger row (`ClaimModelLedgerRepository.hold`) BEFORE a call, booked after;
  no row, no call. `closeRun` ADDS to `costMicroUsd`: never set it again, or the model cost is lost.
- **Time:** the step ends 1 s before the run's work deadline (`research-claim-model-wiring.spec.ts`).
- **Change a guard or prompt only after re-measuring** with `scripts/qa/research-claim-comparison/`; keep
  `corpus-hard.json` untuned.

## Research governance and metrics (plan B8, ADR-248, 2026-12-01)

Modules `src/modules/governance/` and `src/modules/metrics/`.
[Guide](../../docs/04-backend/service-guide-research.md#research-depth-budgets-cost-and-provider-health-adr-248).

- **`ResearchManager.run` is the enforcement point** (`ResearchRunGovernorService.govern`). A new way to start a run
  goes through it. Depth 0-1 asks nothing; from 2 the plan is read (`enforceTrial: false`).
- Order: plan cap (`research_plan_limits`, else `fallbackMaxDepth` <= 3) -> level 5 switch (admins too) -> under a
  per-user advisory lock: spent money budget = level 1; level 4-5 needs a monthly deep run and room for the upper
  estimate. Unreadable plan or ledger = at most 3. **Never raise a depth without a readable plan row.**
- A lowered depth is a `Research depth was limited to level N: ...` bundle warning. A crawl has no depth.
- The depth table an admin edits replaces `RESEARCH_DEPTH_BUDGETS` (queries 1-14, pages 8 up to the registry bound of `research.depth.pages5` (30), never decreasing; the cap follows that registry bound, so the built-in table always saves).
- **A new metered call reports itself:** `ResearchSpendService.record(userId, kind, delivered, providerKind?)` after
  the settle (or the `ResearchUsageLease` `onConsumed` argument). Count only what the allowance consumed. Inside a run
  it lands on the run's row (async-local scope); outside, on the user's row of the day.
- The ledger (`research_cost_entries`, 400 days) holds ids and counts only: never a query, URL or page text.
- Prices start at 0. Never ship a vendor price as a default.
- Metrics (`GET /api/v1/metrics`, internal, no nginx route): bounded enum labels only. A new metric goes in
  `research-metrics.constants.ts`, the dashboard `infra/grafana/dashboards/claw-research.json` and
  `docs/08-runtime-devops/metrics-and-dashboards.md`; a root test fails on an undeclared dashboard metric.
- The `governance` core module depends on no research module (fetch and search inject it, `@Optional()`). The admin
  controller lives in `governance-admin.module.ts` because it reads `SearchModule`.

| Method | Path                                          | Notes (admin + `RESEARCH_PROVIDERS_MANAGE`)          |
| ------ | --------------------------------------------- | ---------------------------------------------------- |
| GET    | `/api/v1/research/governance`                 | Settings, plan rows, built-in depth table            |
| PATCH  | `/api/v1/research/governance`                 | Level 5, fallback cap, depth rows, unit prices       |
| PUT    | `/api/v1/research/governance/plans/:slug`     | `{maxDepth, monthlyDeepRuns, monthlyBudgetMicroUsd}` |
| DELETE | `/api/v1/research/governance/plans/:slug`     | A seeded slug returns at boot                        |
| GET    | `/api/v1/research/governance/costs`           | `?days=&groupBy=user\|thread&limit=`                 |
| GET    | `/api/v1/research/governance/provider-health` | Counts since process start, breaker state            |

## Run time budget (chat waits 60 s)

A search-family run has one work deadline, **52 s from its start** (`research-run-budget.constants.ts`); past it nothing
waits on another service, because chat-service drops the whole run at 60 s. SITE_CRAWL is outside it (chat waits 300 s).

- Plan lookup: 3 s, then the plan counts as unreadable. Ledger transaction: 2 s wait + 5 s run.
- Every search provider, a picked one included: its own timeout, never above 20 s.
- Usage settlement: waited for 1.5 s at most; it goes on in the background.
- Page phase: 30 s, shorter only when less time is left. A run that extracts keeps 6 s free after it.
- Extraction: 6 s. When time is up, extracted pages are delivered, the rest keep the text that was read, the bundle says
  so, and a hold granted late is released.
- Database calls have no bound of their own. A new awaited call on this path must be added to the sum in
  `research-run-time-budget.spec.ts`.

## Background ("deep") research jobs (ADR-253, 2026-12-01)

`modules/deep-research/`. [Guide](../../docs/04-backend/service-guide-research.md#background-deep-research-jobs-adr-253).

- **Who starts a job (ADR-307):** a person on the page, or chat-service through the one internal route
  (`ServiceTokenGuard`). Nothing else starts one. Every start asks auth-service `admit` first.
- Off by default (DB switch + per-plan rows, no seed, no env var). Free is allowed: auth-service decides the plan and the
  monthly count; `research_job_plan_limits` keeps only the size bounds. No `DEEP_JOB_BLOCKED_PLANS`.
- **Charge before the call:** `queriesUsed` / `pagesUsed` go up in a checkpoint before anything is sent. Every write
  of a running job goes through `ResearchJobRepository.checkpoint`/`finalize`, fenced by `leaseToken`. A new write
  that is not fenced lets a dead worker overwrite a live one.
- Every lease comes from `leaseUntilFor(searchIntervalMs)`; a longer step must stay well under it between two
  heartbeats. `release` refuses a job with a cancel waiting: end it, never re-queue it.
- **Renew before every slow or paid call** in a loop or a chain of calls: `renewSliceLease(jobs, context)`; false = pay for nothing
  more. Planning in every language outlasted the lease before this (2026-12-31).
- Searches: `executeExpansion(..., NO_GOOGLE_ROUTE)` only. Pages: `FetchService.fetchPage` only, no link following.
- Queries are code-written: a derived query is the topic head plus ONE title word. Never put page text, a URL or a
  model's output into a query here without a new decision (injection).
- Metered calls run inside a `ResearchSpendService` scope so the job and the ledger row carry their cost.
- The result is the shared `EvidenceBundle` on the job's `ResearchRun`; keep new warnings fixed text and numbers.

## Roles: the API and the job worker are two containers (2026-12-17)

- `RESEARCH_ROLE` `api` | `worker` | `all` ([guide](../../docs/04-backend/service-guide-research.md#update-2026-12-17---deep-research-jobs-run-in-their-own-container-slice-dr-worker)).
  The API process never runs a job; the worker never serves HTTP, migrates, seeds or sweeps. **A new loop, consumer or seed gets a
  role check** (`currentRoleRunsApiLoops()` / `currentRoleRunsJobWorker()`), or the worker runs it a second time.
- Production refuses an unset or `all` role. Never set it in `.env`; compose sets it per container.
- Keep `enableShutdownHooks` in both bootstraps: it is what hands a job back on SIGTERM.
- Worker numbers are `research.deepWorker.*` settings read through `DeepWorkerLimitsService` (one reading per slice in
  `context.limits`); lease and back-off use `sliceLeaseUntil(context)` / `backoffDelayMs(n, limits)`. No new constants here.
- A worker container change touches `docker/docker-compose.{dev,prod}.services.yml`, the egress and known-service lists of the
  watchdog and `tools/__tests__/deploy-prod-research-worker.test.mjs`.

## Admission and settlement (ADR-307, dr-admission)

- One `requestKey` is one job and one hold: PENDING row first (`stage ADMITTING`), `admit` outside the lock, conditional
  activate. While a key's row is pending auth-service is never asked again: a crash between hold and insert is released by the stale sweep (a 409 release is retried), and the next start of that key starts afresh with a new consent. A CONSUME of an unknown request is an alert, never a loop.
- Settlement: the count and dollar go back unless a REPORT (`reportMarkdown`) was delivered; a per-job refusal never blocks the round (only an outage does); only auth-service's own `DEEP_RESEARCH_REQUEST_UNKNOWN` 404 means unknown request. `stage` is shared with the planner: test the two pending values with `isPendingStage`, never `stage === null`.
- Every end path calls `DeepJobEndManager.ended(jobId)` (a new path must too). Settlement is `settlementOf` (pure) and
  `settledAt` is written only after auth-service answers; the loop retries. Never settle from anywhere else.
- Job searches and page reads run inside `runOnJobBudget`; `ResearchUsageService.reserve` is a no-op there. Chat research
  is unchanged.
- WRITING is an active status; only RUNNABLE statuses (QUEUED, RUNNING) are claimed. Delete finished jobs only.
- **Ledger jobs hold before every paid call** (price rule above 1; none is started yet). Ask `DeepJobLedgerService` before
  sending, end every hold once, and book through `runOnLedger` so money is never added twice. A new paid call in a job needs
  its hold and a stable operation id. [Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-30---the-job-charge-ledger).
- **Money outlives the report.** Removing a job (owner, retention) empties it through `REMOVED_JOB_TEXTS`, keeps the row, its charges
  and the mark that a report existed. Never delete a `research_jobs` row outside account deletion or an unanswered start, and
  never set `reportMarkdown` to null on a job that had a report: it would be refunded.
  [Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-30---the-money-of-a-job-outlives-its-report).
- **A report has its own expiry date.** Every owner read goes through `readableJob` (an expired report is refused before
  cleanup); never read an owner's job with `VISIBLE_JOB` alone, and never derive deletion from today's platform number for a
  dated job. `stampReportExpiry` writes the date once. Combine visibility rules with `AND`: `VISIBLE_JOB` already has an `OR`.
  [Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-31---each-report-has-its-own-expiry-date).
- Sizes and the daily start limit are `research.deepAdmission.*` registry settings, never constants. A size has ONE number per limit: pages read are `research.deepDiscovery.standardMaxPages` / `largeMaxPages` (500 / 1,500; the admission page keys were removed), minutes 30 / 90, searches 300 / 600, money $0.75 / $1.25 (fallback only), pages studied 160 / 300, sources cited `research.deepHandover.evidenceSources` 120. The worker enforces `deepJobBoundsOf` = the LOWER of the caps saved on the job and the size's registry number now, except money: the money cap saved on the job (the plan's per-job cap, or a bought budget less the margin, ADR-311) wins and the size's money number is only the fallback for a job with none (found by the live budget QA 2026-12-18: a $20 budget ran under the $0.75 size number); the job view shows the same bounds. The platform `ResearchJobConfig` caps and new plan rows default to the code ceilings and an unsaved config row (`updatedBy` null) reads as the ceilings, so untouched defaults never clamp below a size.
- A job's end is one `audit.event` line (`finish`) plus the K3 count, both in `DeepJobEndManager.ended(jobId, first)`; there is no `research.deep_job.finished` event. A late report passes `first = false`.

## What a finished background job adds (ADR-281, 2026-12-11)

- One metered academic round per job, topic text only, at most 5 academic APIs.
- The one-call report was removed in dr-planner-notes: chat-service writes the report from the evidence route (below).
- Ready and did-not-finish notices go through auth-service; a cancel sends none. Deploy auth-service first.

## Planner, notes, gaps and hand-over (ADR-307, 2026-12-17)

- **Model output and page text are hostile.** The planner sees only the topic and focus. A query reaches the queue
  only through `vetQuery` (no address, no operator, length, count). Page text is fenced between random markers; a page
  that addresses a model keeps no note and sends no text. Citation numbers are fixed in code at hand-over.
- **Off switches:** `research.deepPlanner.enabled` and `research.deepNotes.enabled` (default on) are read before any lookup or paid call. Emptying a role is NOT an off switch: routing's seeding refills it at the next boot.
- **One model mechanism:** `DeepModelCallService` (hold on the cost ledger, call, book, inside the job's money cap).
  Roles `RESEARCH_PLANNER` and `RESEARCH_NOTES` live in routing-service; an empty role skips the step.
- Every planner/notes/gap/hand-over write of a running job is fenced by `leaseToken`; write-back writes are fenced by job state.
- **`research.deepHandover.enabled` is ON by default** (chat-service writes the report, ADR-307). A job in `WRITING` waits for
  chat-service, which consumes `research.deep_job.sources_ready`; switch it off if the writer breaks and no job waits for it.
- A job that ends (write-back, sweep) calls `DeepJobEnder.ended(jobId)`. A new tunable goes in `deep-planner.settings.ts`.

## The runs list sends cut snippets (2026-12-03)

[Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-03---the-runs-list-sends-cut-snippets).

- `GET /research/runs` (admin runs page) returns each evidence snippet cut to
  `RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS` (600, ellipsis included) with `snippetTruncated: true` on a cut item
  (`toRunListView`, called by `ResearchService.listRunsForList`). A copy: the stored row is untouched.
- The list also leaves out `bundle.items[].structured` (`RESEARCH_RUN_LIST_OMITTED_ITEM_KEYS`; no flag). Add a key
  there only after checking that no reader of the list uses it.
- `GET /research/runs/:id`, `POST /research/runs` and every `internal/research/runs` caller (chat, threads, live)
  still get the whole snippet and `structured`. A new reader of the LIST must not need the full text or
  `structured`; send it to the detail route.
- Budget (`research-run-list-view.utility.spec.ts`): 30 runs x 40 items, 7.69 MB before, 1.24 MB after, under 1.5 MB.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion wipes the user's research data (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the ONE subscriber for that pattern; extend it, never add a second).
Auth re-publishes the same `eventId` at +1h and +24h (`round` 1, 2): the handler is idempotent and cheap on an empty user.
Scoped by the event's user id only, batches of 500, children first, a 2,000-turn cap that THROWS so the broker retries.

Hard-deleted: `research_claim_evidence`, `research_claims`, `research_sources`, `research_runs` (bundle and trace with them),
`research_job_sources`, `research_job_charges`, `research_jobs`, `runtime_crawl_pages`, `runtime_crawl_runs`, `search_runs`, `fetch_jobs`.

Kept with every personal identifier removed (they feed the PLATFORM's monthly money budget, per-plan allowances and the
$1/day speech budget; deleting them would let spend go uncounted): `research_cost_entries` (userId becomes a fresh random
`deleted:<uuid>`, `threadId` and `jobRef` null, a `direct:<userId>:<day>` ledger key is rewritten; a `run:<runId>` key stays
so a run still closing finds its row, and that cuid names no one) and `research_media_transcriptions` (userId replaced; the
row never held a URL, name or text). Admin settings rows whose `updatedBy` named the user get `updatedBy = null`.

Not the user's, so it stays: `page_cache` (shared by URL), search providers, platforms, fetch strategy memory, the search
result cache (`research:search:v1:`, keyed by a hash of query and providers). Redis `research:media:v1:<sha256(userId\nurl)>`
(a delivered transcript) cannot be listed by user; it expires on its own within 1 hour (`SPEECH_CACHE_TTL_SECONDS`), before
the +1h round. Nothing is written to disk by user. A deep job or run still in flight for the deleted user loses its rows and
its later writes fail; the +1h and +24h rounds remove anything it managed to write after the first pass.

## A run's error is a code and a key (2026-12-12)

Every route that returns a `ResearchRun` to a browser (`GET /research/runs`, `GET /research/runs/:id`, and `POST /research/runs`
through `ResearchService.runForUser`) goes through `toSafeRunView`. A run with an `errorMessage` carries `errorCode`
(`ResearchRunErrorCode`) and `errorMessageKey` (`research.runError.<code>`), both read from the already-safe sentence, never from stored
text; `errorMessage` stays as the fixed sentence. A new route returning a run must use the same view. Guide:
`docs/04-backend/service-guide-research.md` -> "Update 2026-12-12".

## Admin-tunable settings live here (rule 76, ADR-295, ADR-300, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-research.md#admin-tunable-settings-rule-76-adr-295-adr-300). research-service is on the shared
`@claw/shared-settings-nest` package: `modules/tunable-settings/` owns the `research.*` keys (registry, actor resolver, exception factory, wrapper module).

- **A number an admin may retune is a key in `settings/research.settings.ts`, not a constant.** Read it with
  `settings.get(researchSettingsRegistry.settings.<name>)` from the injected `CachedSettingsReader` (import `TunableSettingsModule`). Today:
  `crawlDefaultMaxPages` (20, 1 to 100, caution, live; only when the request named no size) and `sourceRetentionDays` (30, **30 to 90, raise-only**, dangerous).
  Their old constants are gone; each `default` is the old value, pinned by `research.settings.spec.ts`. A spec that builds a service needs a reader
  (`createLoadedSettingsReader` in `modules/tunable-settings/__tests__/support`).
- **Retention can only go up.** Lowering it deletes stored sources and claims sooner and that cannot be undone, so the minimum is the default (30).
  `ResearchSourceRetentionService` also floors the value at the key's `min`. Never lower the minimum or add a second path that deletes sooner.
  `CRAWL_MAX_PAGES_CEILING` (200) stays a constant, `invariant(security)`: the setting's max (100) is below it and `SiteCrawlManager` clamps to it.
- **Routes are `/api/v1/admin/research/tunable-settings`** (nginx needs `/api/v1/admin/research` to this service; the bare `/api/v1/admin` goes to auth).
  `GET` needs `ADMIN_SYSTEM_VIEW`, `PUT`/`DELETE` need `ADMIN_SETTINGS_MANAGE`, a reason and `expectedVersion`; the class is `@Roles(ADMIN)`.
  `GlobalExceptionFilter` copies only `min`, `max` and `currentVersion` from a `BusinessException`'s details (`pickSettingsErrorDetails`).
- **Migration `20261212160000_tunable_settings`** is additive and idempotent; the boot seeder is `ON CONFLICT DO NOTHING`. The actor ids have no foreign
  key and account deletion clears them (`clearSettingStamps`). Metrics: `claw_research_settings_*` through `ResearchMetricsService.registerSection`
  on the existing `GET /api/v1/metrics`. Rollback: `DELETE` the key; an older image ignores the tables.

## Deeper research is a set of settings (2026-12-16, owner decision "Aggressive")

[Change note](../../docs/changes/2026-12-16-deeper-research-settings.md). The numbers that set how wide one research turn goes are registry keys in
`settings/research.settings.ts`, read once per run into a `ResearchTunables` snapshot (`utilities/research-tunables.utility.ts`, falls back to the
seeded defaults when no reader or the reader throws). Paid-call growth up to about 3x per turn is approved; turn any key down to cut it.

- **Merge cap** `research.search.mergedResultsCap` (16, 8 to 40): research paths keep this many merged hits, not one provider's ask. Plain `execute()` is unchanged.
- **Results asked per provider** `research.search.resultsSearchOnly|resultsSearchThenFetch|resultsSearchAndExtract` (10, 1 to 25). Extract is never below
  search (a relation plus `resultsAskFor`). Each vendor's real ceiling (`PROVIDER_RESULTS_CEILING`: Ollama web 10, SerpAPI 10, Brave 20, Tavily 20) clamps the ask.
  chat-service no longer sends `maxResults` unless the caller named one.
- **Pages read** `research.pages.fetchTopN` 12, `maxPerHost` 2, `concurrency` 6, `phaseDeadlineMs` 30000; run deadline `research.run.workDeadlineMs` 52000
  (45000 to 53500: chat waits 60 s minus 5 s margin minus 1.5 s settlement). `ensureDeadlineOrder` keeps run deadline >= phase deadline + 6000 ms.
- **Paid expansion** `research.search.paidExpansionMaxPerRun` (2, 0 to 4, dangerous): Exa and Firecrawl may answer that many expansion/later-round queries
  per run (`PaidExpansionBudget`). `publicConfig.expansion` on a provider still overrides.
- **Provider page text** `research.useProviderContent` (true), `providerContentMinChars` (1500), `exaMaxCharacters` (4000). Exa `text`, Firecrawl `markdown`,
  Brave's passages and Ollama's `content` can satisfy a page read with no fetch, only if long enough, not thin (`isThinProviderText`) and
  `FetchService.mayUseProviderText(url)` is true (domain policy and robots outcome ALLOWED). In a chat run the text lives in `ResearchRunState`, never on
  evidence items; the page carries no `fetch` provenance. Everything still passes the existing guards.
- **Deep research uses the same text** (2026-12-30). A hit keeps it apart from its excerpt (`providerText`, up to `DEEP_JOB_SNIPPET_MAX_CHARS`); the
  excerpt stays the search snippet, cut to `DEEP_JOB_SEARCH_SNIPPET_MAX_CHARS` when there is page text, because some providers send the whole page as
  their snippet. `markProviderReads` marks the usable, allowed ones (only with `useProviderContent` on) and only the checkpoint of a marked hit puts
  the page text on the row, as read (`readRoute` VENDOR), adding to `pagesRead` and `pagesAttempted` but never `pagesUsed`, so it costs no page of
  the job's budget. A refused page, and a social post, keep the short snippet. Notes stay capped by their own setting.
- **"Could not be opened" means tried and failed** (2026-12-30): `pagesAttempted - pagesRead`. A link the job never tried is listed with how it is
  known (search snippet), in the report evidence and on screen.
- **SerpAPI extras** `research.search.serpApiExtraRows` (5, 0 to 10): `answer_box` and `related_questions` become bounded evidence rows (schema-validated).
  Not yet used as follow-up query ideas.
- **Depth tables** `research.depth.queries0..5`, `research.depth.pages0..5`, `research.google.queries0..5`, `research.google.pages0..5` (Google depth 1 is now 2 pages;
  depth 2 pages moved 1 to 2 to stay monotonic). `googleMaxQueriesPerRun`/`googleMaxPages` overrides still win. A governance `levelBudgets` row equal to the
  seeded default defers to the live registry; a different stored row still overrides.
- **Constants kept** (each with `// invariant(...)`): `EVIDENCE_FETCH_TOP_N` 8 (governance floor), `RESEARCH_EXTRACTION_BUDGET_MS`, `RESEARCH_RUN_DEADLINE_CEILING_MS` 53500.
- **Chat keys** `chat.researchMaxRounds` (3, 1 to 5) and `chat.researchRoundsBudgetMs` (60000) replace the two chat constants.
- **Measure it** (local or dev stack only, never production): `node scripts/qa/research-depth-measure.mjs --base http://localhost:4000 --depth 1`.

## Custom search providers: GENERIC_HTTP (2026-12-17)

A row of kind `GENERIC_HTTP` is a search API described by data; `GenericHttpAdapter` is driven only by `publicConfig.mapping`
(strict zod, `search/schemas/generic-http-mapping.schema.ts`; runbook [`skills/add-a-search-provider.md`](../../skills/add-a-search-provider.md),
detail in the [service guide](../../docs/04-backend/service-guide-research.md)). Rules that must keep holding:

- **The mapping is checked on save and again on use** (`SearchProviderService.assertConfigAllowed`, `parseGenericMapping`). Unknown keys
  refused; field paths are plain dotted property paths, never evaluated; `__proto__`, `prototype`, `constructor` are refused as keys,
  path segments and parameter names; `readGenericPath` reads own properties only (arrays by index only).
- **No key in `publicConfig`**, for any kind: a credential-shaped value or a non-empty value under `api_key`, `token`, `secret`,
  `password` or `authorization` is a 400 `CONFIG_INVALID` that names the path and says the key belongs in the key field. The key is
  placed only in the header or query parameter the mapping names, and is in no error, log line, URL that is logged or answer: every error
  the adapter throws is a fixed sentence (`GenericHttpSearchError`); never add the URL, a header or provider text to one.
- **A saved key follows its host** (all kinds): `update` that changes the scheme, host or port of the base URL needs a new key in the same request, or an explicit clear (`secretConfig: {}`, which really clears it); otherwise 400 `SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST` and nothing is saved. The stored key is never dropped or sent on silently. Another path on the same host is fine.
- **Request paths refuse `%2e`, `%2f` and `%5c`** in any case (the URL parser turns them into dot segments or a new authority).
- **Egress is the shared pinned client** (`pinnedFetch`, `httpsOnly`, `redirect: 'error'`), never `fetch`, plus `assertSafeRequestUrl`
  on the key-free URL. The base URL must be https on a public host with no login, query or fragment.
- **The reply is hostile text**: `readReplyBody` (8 MiB), JSON content type only, each field cut to a size and stripped of control
  characters, result links plain http(s) with no login, no `raw` kept. Row 21f of `context/upload-entry-points.md`.
- **Errors reach the existing breaker through the message**: out of credit reports `HTTP 402`, rate limited `HTTP 429`, retryable
  `HTTP 503` (`genericStatusError`). One provider out of credit never fails a search.
- **The seven coded adapters are unchanged**: `search-adapters-request-pin.spec.ts` pins their request bytes; change one on purpose
  and edit its line there in the same commit.

- `POST /research/search-providers/:id/try` (admin, body `{ sample? }`, served by `vendor-read/controllers/search-provider-try.controller.ts`): a search row runs the fixed sentence (or the admin's vetted search words) and returns the first 3 results (title, address, snippet) or a fixed failure sentence. A paid vendor row is read with a safe sample for its `PlatformReadKind` (`VENDOR_TRY_SAMPLES`; a typed `sample` passes `trySampleFor`, the same checks a job's input passes, else 400) through the very read path a job uses. Records nothing, never echoes the adapter's raw error. See "Admin Try and Test of a vendor row" below.
- `POST /research/search-providers/:id/test` (admin, same controller): a mapped vendor row is proved by the same sample read (counted, flat price of a few thousandths of a cent to a cent); an actor row keeps the free key check, because a run is never started to test.

## Deep research reuse (2026-12-31, off)

- `DeepReuseService` and `research_public_artifacts` ([ADR-354](../../docs/13-adr/adr-354-deep-research-reuse-keeps-public-addresses-only.md)). Never add an owner, job, topic or text column, never let a chat-started job take part, and raise `DEEP_REUSE_POLICY_VERSION` when what is stored or matched changes.

## Deep research discovery (2026-12-17)

- Discovery goes to every `findForDeepResearch()` row; chat research keeps `findEnabled()` (no `deepResearchOnly`, no archived). Never ask a
  Deep-research-only row from chat code.
- Reading is `DeepJobPagesManager` only, through `FetchService`, in waves (charge, read, record). Selection is the pure `selectPages`;
  never add a second picker. Keep only the capped excerpt of a page.
- Every number is a `research.deepDiscovery.*` setting; the hard ceilings in `deep-discovery.constants.ts` are invariants.
- The planner supplies queries through `job.researchPlan.queries` only (`plannedQueriesOf`); social search comes through `DeepJobSocialSearchPort`.
- Free discovery sources (GDELT, Marginalia, Common Crawl index, Wayback CDX) live in `modules/free-discovery`; the job calls them only through `DeepJobFreeSourcesManager`, never from chat. Every reply is hostile input (exact host list, pinned fetch, no redirect, size cap, schema, vetted links), every source has a `research.deepFree.*Enabled` switch, and none may ever stop a job. A new source is a new adapter plus a row in `context/upload-entry-points.md`. Marginalia needs `MARGINALIA_API_KEY`.
- K1/K2/K3 (`claw_research_deep_*`) are admin-only counts; never put them in a user reply. Coverage: `context/deep-research-coverage.md`.

## Vendor reads (ACTOR_RUN, PLATFORM_READ, 2026-12-17)

- Code lives in `src/modules/vendor-read/` (client, spend counters, settings, services, templates) plus `search/adapters/actor-run.adapter.ts`. `VendorCoreModule` holds the shared parts so `SearchModule` can import it without a cycle.
- Job-only: `isJobOnlyProvider` (`search/utilities/job-only-provider.utility.ts`) is the single test; the repository filter, `assertEnabled` and the adapter all use it. Never add a chat path to these rows.
- Config on save: `vendorReadConfigError(kind, publicConfig)` refuses cookie, session, token, password and login style keys (`FORBIDDEN_CREDENTIAL_KEY_PATTERN`). Placeholders are `{{query}}` and `{{limit}}` only, whole-value.
- Money is micro-USD in Redis counters (`VendorSpendService`): reserve, give back, settle. Keys `research.vendor*`; platform switches default off. A new vendor platform needs an enum value, a switch key, a template and the spec pin of the key count.
- Replies are untrusted bytes: keep the caps in `vendor-read.constants.ts` and the rows in `context/upload-entry-points.md`.
- Look for a marker such as `{{...}}` or an email in typed text with `indexOf` or `includes`, not an unanchored pattern like `/\{\{[^}]*\}\}/`: it rescans from every start and the CI CodeQL step fails on it (`js/polynomial-redos`).

## Deep research admin dashboard (slice dr-dashboard)

- Admin-only read routes `GET research/deep/admin/dashboard` and `/jobs` (`DeepResearchDashboardController`). An admin sees job metadata, never another user's
  question, report or sources: the list reads through `adminJobSelect`; do not add a text column to it. The search is an exact id.
- Every dashboard read must stay bounded by the `createdAt` or `status` index. Today's vendor spend comes through the `VendorDaySpendPort` seam.
- The worker has no HTTP server: alert gauges are database-backed and served by the API (`DeepGaugesService`, names in `deep-gauges.constants.ts`). A new alert
  needs a gauge there, a promtool test, and an entry the monitoring guard test can find.

## Deep research discovery (2026-12-17)

- Discovery goes to every `findForDeepResearch()` row; chat research keeps `findEnabled()` (no `deepResearchOnly`, no archived). Never ask a
  Deep-research-only row from chat code.
- Reading is `DeepJobPagesManager` only, through `FetchService`, in waves (charge, read, record). Selection is the pure `selectPages`;
  never add a second picker. Keep only the capped excerpt of a page.
- Every number is a `research.deepDiscovery.*` setting; the hard ceilings in `deep-discovery.constants.ts` are invariants.
- The planner supplies queries through `job.researchPlan.queries` only (`plannedQueriesOf`); social search comes through `DeepJobSocialSearchPort`.
- Free discovery sources (GDELT, Marginalia, Common Crawl index, Wayback CDX) live in `modules/free-discovery`; the job calls them only through `DeepJobFreeSourcesManager`, never from chat. Every reply is hostile input (exact host list, pinned fetch, no redirect, size cap, schema, vetted links), every source has a `research.deepFree.*Enabled` switch, and none may ever stop a job. A new source is a new adapter plus a row in `context/upload-entry-points.md`. Marginalia needs `MARGINALIA_API_KEY`.
- K1/K2/K3 (`claw_research_deep_*`) are admin-only counts; never put them in a user reply. Coverage: `context/deep-research-coverage.md`.

## Vendor reads (ACTOR_RUN, PLATFORM_READ, 2026-12-17)

- Code lives in `src/modules/vendor-read/` (client, spend counters, settings, services, templates) plus `search/adapters/actor-run.adapter.ts`. `VendorCoreModule` holds the shared parts so `SearchModule` can import it without a cycle.
- Job-only: `isJobOnlyProvider` (`search/utilities/job-only-provider.utility.ts`) is the single test; the repository filter, `assertEnabled` and the adapter all use it. Never add a chat path to these rows.
- Config on save: `vendorReadConfigError(kind, publicConfig)` refuses cookie, session, token, password and login style keys (`FORBIDDEN_CREDENTIAL_KEY_PATTERN`). Placeholders are `{{query}}` and `{{limit}}` only, whole-value.
- Money is micro-USD in Redis counters (`VendorSpendService`): reserve, give back, settle. Keys `research.vendor*`; platform switches default off. A new vendor platform needs an enum value, a switch key, a template and the spec pin of the key count.
- Replies are untrusted bytes: keep the caps in `vendor-read.constants.ts` and the rows in `context/upload-entry-points.md`.

## Deep research discovery (2026-12-17)

- Discovery goes to every `findForDeepResearch()` row; chat research keeps `findEnabled()` (no `deepResearchOnly`, no archived). Never ask a
  Deep-research-only row from chat code.
- Reading is `DeepJobPagesManager` only, through `FetchService`, in waves (charge, read, record). Selection is the pure `selectPages`;
  never add a second picker. Keep only the capped excerpt of a page.
- Every number is a `research.deepDiscovery.*` setting; the hard ceilings in `deep-discovery.constants.ts` are invariants.
- The planner supplies queries through `job.researchPlan.queries` only (`plannedQueriesOf`); social search comes through `DeepJobSocialSearchPort`.
- Free discovery sources (GDELT, Marginalia, Common Crawl index, Wayback CDX) live in `modules/free-discovery`; the job calls them only through `DeepJobFreeSourcesManager`, never from chat. Every reply is hostile input (exact host list, pinned fetch, no redirect, size cap, schema, vetted links), every source has a `research.deepFree.*Enabled` switch, and none may ever stop a job. A new source is a new adapter plus a row in `context/upload-entry-points.md`. Marginalia needs `MARGINALIA_API_KEY`.
- K1/K2/K3 (`claw_research_deep_*`) are admin-only counts; never put them in a user reply. Coverage: `context/deep-research-coverage.md`.

## Platform links inside a job (slice dr-platform-links, 2026-12-17)

- A source whose link a platform adapter recognises (`PlatformContentService.supports`, pure) is read by `DeepJobPagesManager` through
  `PlatformContentService.read` with `deepResearchJobId` and `deepResearchBudgetMicroUsd` (a fair share of the cap minus the spend so far, `shareOfBudget`; null with no cap: links of one wave are read side by side and together never pass the cap); every
  other link still goes through `FetchService`. Free readers come first inside that service; the per-platform switches, per-job and per-day caps hold there.
- A paid read's cost (OK and BLOCKED answers) is booked once per link with `spend.recordCost(PLATFORM, 'VENDOR')` into the slice tally and added to the job's
  `vendorCostMicroUsd`. Never read `VendorSpendService.jobSpent` for it (double count). A blocked or throwing link is one failed page, never a failed job.
- Platform text is untrusted: `platformRecordPage` keeps strings only, drops control and direction characters, caps each line and the excerpt (6000).

## Vendor reads (ACTOR_RUN, PLATFORM_READ, 2026-12-17)

- Code lives in `src/modules/vendor-read/` (client, spend counters, settings, services, templates) plus `search/adapters/actor-run.adapter.ts`. `VendorCoreModule` holds the shared parts so `SearchModule` can import it without a cycle.
- Job-only: `isJobOnlyProvider` (`search/utilities/job-only-provider.utility.ts`) is the single test; the repository filter, `assertEnabled` and the adapter all use it. Never add a chat path to these rows.
- Config on save: `vendorReadConfigError(kind, publicConfig)` refuses cookie, session, token, password and login style keys (`FORBIDDEN_CREDENTIAL_KEY_PATTERN`). Placeholders are `{{query}}` and `{{limit}}` only, whole-value.
- Money is micro-USD in Redis counters (`VendorSpendService`): reserve, give back, settle. Keys `research.vendor*`; platform switches default off. A new vendor platform needs an enum value, a switch key, a template and the spec pin of the key count.
- Replies are untrusted bytes: keep the caps in `vendor-read.constants.ts` and the rows in `context/upload-entry-points.md`.

## Admin Try and Test of a vendor row (2026-12-17, slice `fin-try-button`)

- `ProviderTryService` (`vendor-read/services`) owns Try and Test; `SearchProviderService.tryOut(id, words?)` stays the search-row path and `testConnection(id, probe?)` takes an optional probe. The routes moved to `SearchProviderTryController` (same paths) because the vendor read needs `VendorReadService`, which needs the search module.
- One safe sample per `PlatformReadKind` (`vendor-try-samples.constants.ts`: public, stable, famous account, video, post or topic; a Reddit post link that `redditPostParts` accepts; one hashtag for Instagram). Text typed by an admin is length capped (300) and vetted by `trySampleFor` like a job input (public link on the row's own platform, plain handle, search words with no email or key); otherwise 400 `research.search_provider.try_sample_invalid`.
- `VendorReadService.tryCall` is the only caller path: same checks, money hold, request and reading as `call`, with the row cut by `limitedForTry` to the registry settings `research.vendorTryMaxChargeMicroUsd` (default 50000 micro-USD, because the Facebook actor refuses any run capped under $0.024, 0 = off; an actor is told the smaller cap and items, a flat-price mapped row dearer than the cap is refused) and `research.vendorTryMaxItems` (default 3). The money is held under a one-off id `admin-try:<uuid>` so the day counter and the platform caps still see it; the platform switch is not asked (an admin proves a row before turning its platform on). Chat research never reaches it: `vendor-read-isolation.spec.ts` pins one caller of `tryCall`, admin-only roles, and the unchanged job-only filters and `ActorRunAdapter` refusal.
- Failures are fixed sentences chosen from the skip reason and failure kind (`VENDOR_TRY_MESSAGES`), never a word of the vendor's reply.
- Reply fields proved live 2026-12-17: Instagram profile post date is `timestamp` (also `takenAt`); X profile `recent_posts[].created_at` can be null, which is a post with no date, never a failure.
- **Corrections table** (`search/seeds/search-provider-corrections.ts`, applied by `SearchProviderCorrectionService` after the seed): the seeder never touches an existing row, so a fix to rows production already holds is one entry naming a template slug and the exact old value of each field (config path and/or `timeoutMs`). It is applied only to a non-archived row made from that template whose fields all still equal the old value; an edited row, a hand-made row and the old providers are never touched; each entry is one write and is idempotent. Today: Serpent web timeout 15000 to 30000, Serpent News list path `articles` to `results.articles`, Serpent Instagram post date `date` to `timestamp`. Add an entry for the next seed mistake; never edit or remove an old one.

## Out of credit, every kind (2026-12-17)

- One typed signal for every kind: an adapter turns its own vendor's out-of-credit answer into `GenericHttpSearchError(OUT_OF_CREDIT)` reported as `HTTP 402` through `failedSearchError` (`search/utilities/provider-out-of-credit.utility.ts`). The table there is each vendor's documented answer: SerpAPI 429 with "run out of searches" (a plain 429 is the hourly limit), Brave 429 with `QUOTA_LIMITED` or 402, Tavily 432 and 433, Exa and Firecrawl 402, Ollama web 402 (not documented by Ollama; 429 stays a rate limit and falls back). A new coded kind adds its row there, not its own check. A speed limit and any other failure keep their old message.
- `SearchProviderCreditService.markExhausted(row)` is the one place that marks, audits and tells the admins once (per vendor outage). Search calls it through `onSearchFailure`; `VendorReadService.switchOff` calls it for vendor reads before it switches the row off.
- Recovery: `SearchProviderCreditRecheckService` (API role) looks every 5 minutes for marks older than `research.search.creditRecheckMinutes` (default 360, 0 = off). The claim re-stamps the mark, so one process tests a row per interval; one `healthCheck` call decides: healthy clears the mark (and re-enables a vendor row that still carries `CREDIT_OUT_VALIDATION_ERROR`), anything else leaves it, no new notice. The clear-credit button still works. SerpAPI's check is one real search when the quota is back; while empty it is a free 429.
- DataForSEO needed two mapping fields: `request.bodyShape: 'ARRAY'` (the one task object inside a JSON array) and `errors.bodyCode` (a number of the reply, read at a plain dotted path, for vendors that answer HTTP 200 with the real outcome inside: task code 40200 is out of credit, 40202 rate limited). Its key is the Base64 of `login:password`, sent as `Authorization: Basic`.
- Serpent News replies `{ results: { articles: [...] } }`; its links are news.google.com redirects that `DeepJobSearchManager.withArticleAddresses` resolves before anything is ranked or read (`seeds/__tests__/news-links.spec.ts`). A seeded template is created once and never overwritten: a correction to a template already in the database is a data fix.
- Every seeded template (Serpent, SerpAPI per engine, Brave, DataForSEO, the platform reads) has a recorded-shape fixture and a test that maps it (`seeds/__tests__/search-template-fixtures.spec.ts` guards the list).

## Deep research switch has three states (2026-12-17)

- Off / Admins only / Everyone = `enabled`, `adminPreview` (only with `enabled` false), `startedByAdmin` on the job. Use `mayUseWhileSwitch` in
  `deep-research-availability.utility.ts`; never read `enabled` alone for access. `availability` goes to admins only (eligibility).
- `workerSeenAt` is written by raw SQL so `updatedAt` stays. `monthlyJobs` per plan is retired (optional in the DTO, kept when omitted).
- **Why a Try says what it says (2026-12-18, slice `fin-prod-try-fixes`).** A refused vendor call names its status and, when the vendor gave one, a plain kind of refusal (`error.type`, `error.code` or `code`, at most 60 characters of `[A-Za-z0-9_-]`, `vendorRefusalKind`), shown as `(HTTP 404, not_found)`; the vendor's message text and body are never kept or shown. A coded search row (SerpAPI Scholar) that answers out of credit is handled by `SearchProviderService.tryOut` like a search: `SearchProviderCreditService.onSearchFailure` marks the row and tells the admins once, and the Try says "out of credit" in words, not "HTTP 402". Samples: Substack takes the subdomain of a publication still on Substack (`lenny`; `lennysnewsletter` is a 404).

- **Evidence carries the plan size.** `DeepResearchEvidence.size` (Standard or Large) lets chat-service pick the report words for the plan; set by `evidenceOf`.

- **Deep research start: model optional, no NUL.** `startDeepJobSchema` and the internal start take no model; chat-service picks the writer when it writes. Topic, questions and focus with a NUL byte are refused.

## A job of a price rule this image does not run (2026-12-30)

- Every query or write that takes, ends or settles a job carries `knownPricePolicy()` in an `AND` list; every by-id path asks
  `implementsPricePolicy`. A new path needs the same, and a case in `deep-price-policy-fence.postgres.spec.ts`.
- Under a rule above 1 the settlement is `settleDecisionOf`, never `settlementOf` alone, and research sends facts, never an amount.
  A new paid part of a job needs its own `lineKey`; a new way to end a job needs a row in `deep-job-money.spec.ts`.
  [Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-30---ending-and-showing-a-job-with-an-accepted-limit).
- A new rule number is also raised in `LABEL claw.deep-research.price-rules` of the Dockerfile, in the same change
  ([price floor](../../docs/PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again)).
- Leave such a row byte-equal. Only the owner's cancel and delete and an account deletion are written on it.
- A refused write-back is a 503, never a 4xx: chat-service marks the job done after a 4xx and the report is lost.
- [Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-30---a-job-of-a-price-rule-this-image-does-not-run).

## Deep research money cap and bought budget (ADR-311, 2026-12-18)

- The job's cost cap comes from auth's admission (`maxCostMicroUsd`), then the bounds row; `effectiveCaps` in `deep-job-admission.utility.ts` is the one place. A budget purchase is the page or internal start body field `budgetMicroUsd` (a positive integer), consent is `confirmedPriceMicroUsd === budgetMicroUsd`, and `BUDGET_OUT_OF_RANGE` maps to 400.
- `DeepJobSettlementService` sends `spentMicroUsd: job.costMicroUsd` on CONSUME and nothing on RELEASE.
- A job that reaches its cost cap is COMPLETED with the report written from what it found (`deep-job-cost-cap.spec.ts`); it is FAILED only when nothing was found. Do not turn COST_CAP into a failure reason.

## Money per search and page read

- Every network call goes through `ResearchUsageService.reserve`/`settle`, which also takes the money
  (`ResearchCallMoneyService`, surface `RESEARCH`). A new paid vendor path must go through it.
- `runOnJobBudget(userId, work, included)`: pass `included` only for a plan-count job; a bought job is already paid.
- A price of 0 asks nothing. A missing price is sent as `RESEARCH_UNPRICED_MODEL` and refused past the limit.

## Pause states, charge ledger and job indexes (2026-12-30)

[Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-30---storage-for-paused-jobs-a-charge-ledger-and-query-indexes).

- `PAUSED_BUDGET`, `EXTENDING`, `PAUSED_OWNER`, `WAITING_REMOTE`, `research_job_charges` and the new job columns exist and
  written by the pause below. They are active (`ACTIVE_JOB_STATUSES`) and never claimable (`RUNNABLE_JOB_STATUSES`).
- An image from before these states fails a whole list on one such row:
  [runbook](../../docs/11-runbooks/runbook-deep-research-storage-rollback.md).
- A new query on `research_jobs` gets a case in `research-job-query-plans.postgres.spec.ts`: no sequential scan on the
  list, the claim or a sweep.

## Deep research pause at the accepted limit (2026-12-30, dark)

- Every change of a pause goes through `ResearchJobPauseRepository`: one conditional update on (status, `pauseId`,
  `pauseRevision`) on the database's clock. Never write a pause column anywhere else.
- Only `COST_CAP` asks for money, and only when nothing else would stop the job (`pausesAtLimit`). Silence never spends.
- No answer to a top-up is "unknown": the job stays `EXTENDING` and the same approval key is asked again.
- `cancelRequested` or `finishReason` on the row stops every new charge hold. A new paid path must go through the ledger.
- The owner's own pause (`research.deepJob.ownerPause*`, off) uses the same columns. A held job is never moved from under
  its worker: the wish is a flag, applied between two slices. A lapsed owner pause ends as "finish now", not as the limit.
- [Guide](../../docs/04-backend/service-guide-research.md#update-2026-12-30---pause-at-the-accepted-limit-top-up-and-finish-now-dark).

## Deep research option caps (2026-12-30, dark)

`research_jobs.optionCaps` keeps each option's money apart in `ResearchJobChargeRepository.hold`. A step that runs an option must
pass its line key to `DeepJobLedgerService.open`; without caps only the `BASE` line can hold.
`DeepJobOptionsManager` does it for `EXTRA_LANGUAGES` and `EXHAUSTIVE_SEARCH`. The slice's `bounds.maxCostMicroUsd` is the job's own
share (`ownWorkBounds`), never the whole maximum: a new paid step of the job must check against it. No other option has a step.

## Consent before text leaves (2026-12-31, dark)

- `DeepDisclosureService` is the only gate: at admission (before anything is written) and before every slice. A new path
  that sends a job's own words outside calls it first.
- A credential never gets a consent. A consent record never holds the text.
- Withdrawal (`POST research/deep/jobs/:id/consent/withdraw`) must stay honoured by `mayDispatch` even with the switch off.
- [ADR-352](../../docs/13-adr/adr-352-deep-research-asks-before-sensitive-text-leaves.md) lists the gaps.

## Deep research report versions and translation (2026-12-31, ADR-356)

- Never write an edit into `research_jobs.reportMarkdown`: it decides the price. Versions live in `deep-report`.
- A new path that removes a report must also delete `researchReportRevision` and `researchReportTranslation`.
- A translation call only after `DeepReportRepository.claimTranslation` held the whole worst case; keep
  `translationEnabled` default false.
- A shared reader's translation is signed-in only and reuses the owner's row. Never make `shared/translations` public,
  check the link before reading the cache, and translate `publicReportTextOf(...)`, never the raw text.

## Report body limits are bytes (2026-12-31)

A new route that carries a whole report needs its own entry in `body-limit.constants.ts`, sized as characters times 3
bytes, and a non-Latin case in `body-parser.utility.spec.ts`. The default is 100 kB and a refusal loses the report.

## A stopped job starts no new page (2026-12-31)

Anything a Deep research wave starts asks `renewSliceLease` first (`mayStart` in `DeepJobPagesManager`); what never
started is DEFERRED and gives its place back.

## Deep research: small rules of 2026-12-31

- A provider's HTTP 200 with no rows and an error is a failure: `replyCarriesError`, asked only when there are no rows.
- A new focus on resume goes through `ResearchJobPauseRepository.resumeOwner` only, after the privacy check; `planState.replan`
  makes the planner plan again. Never edit `focus` or `researchPlan` of a job elsewhere.
- `research.deepAdmission.expiryNoticeDays` and `research.deepGaps.socialRounds` are 0 (off). `expiryNoticeAt` is written only
  after the notice was handed over.

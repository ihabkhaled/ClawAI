# Autonomous Research & Intelligence Engine — audit and plan

Status: IN PROGRESS (2026-11-28). Owner decisions in §8. Done: the harness council (§3, [ADR-223](../13-adr/adr-223-harness-council-decides-research.md));
B1 + B2 ([ADR-224](../13-adr/adr-224-evidence-store-multi-query-and-research-rounds.md): web-source fence, evidence
store, thread memory, depth budgets, query expansion, search cache, rounds with a gap check, Stop, real counters);
the evaluation golden set (`scripts/qa-lab/research-eval/`, 336 cases, 26 languages); B3
([ADR-225](../13-adr/adr-225-research-platform-registry.md): 36-platform registry with admin page, nine free official
APIs, site-scoped social/news search, the council picks source kinds). Owner-reported fixes ([ADR-226](../13-adr/adr-226-every-turn-sees-the-users-whole-context.md)):
research reads the whole chat and memories, exact-text lookups, near-identical matches, memory never filtered,
any-language matching. B5 ([ADR-243](../13-adr/adr-243-research-validation-and-media.md), 2026-12-01, not
deployed): deterministic source scores with reasons, copy grouping, claim statuses with verbatim quotes, disagreement
and copy notes in the bundle warnings, a claim graph and timeline, a citation-verify route and a fact-check query
inside the depth budget (§9). B6 in part: caption files a read page itself publishes (VTT/SRT, timed claims) and a
cross-site frontier inside the page budget; speech-to-text for media the user links ([ADR-251](../13-adr/adr-251-research-transcribes-only-media-the-user-linked.md), 2026-12-01, not deployed; §9). Video research reads
public watch pages and published caption files only: YouTube's robots.txt disallows `/api/` (captions), so research
never asks YouTube for captions (§6). Source: the owner's brief "ClawAI — Advanced
Autonomous Research & Intelligence Engine" plus "a 3-model harness". Intake per
[rules/26](../../rules/26-prompt-pack-intake-protocol.md): audit first, plan second, deviations stated.

## 1. What exists today (audit verdicts, from code)

| Area                                | Verdict | Where it lives / the gap                                                                                                                                         |
| ----------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Research need detection             | done    | `ResearchGateService.needsWeb` (chat): a model call, keyword backstop only when no model answers (rule 50 §8a). One model, 64 tokens, 6 s.                       |
| Turn intent (text/image/file/video) | partial | `TurnIntentManager.classify` (routing), on the published router chain, keyword fallback.                                                                         |
| Research plan                       | partial | `research-plan.utility.ts`: action, urls, ONE query, maxPages. No entities, sub-questions, languages, platforms or depth level.                                  |
| Search providers                    | done    | research-service `search-adapter.factory.ts`: Ollama Web, Tavily, SearXNG, Exa, Firecrawl, Brave, SerpApi; run in parallel; breaker per process.                 |
| Query expansion                     | missing | One query per run (`research.manager.ts` `runSearch`).                                                                                                           |
| Multilingual retrieval              | missing | Brave pinned to `en`/`us`; no language detection; Wikipedia per-language only.                                                                                   |
| Iterative rounds                    | missing | `ResearchManager.run()` is one pass. Rounds exist only as the chat tool loop (model calls `web_search` again, up to 50 iterations).                              |
| Platform registry                   | missing | No research-side registry (live-service has a video-platform list for capture only).                                                                             |
| Social platforms                    | missing | Reached only when a search engine happens to return them.                                                                                                        |
| Academic / technical                | partial | Official-API fetch for Wikipedia, GitHub README, arXiv, Crossref, HN, for URLs already found. No discovery (OpenAlex, Semantic Scholar, PubMed, Stack Exchange). |
| Crawling                            | partial | `SiteCrawlManager`: one-site BFS, depth 3, ≤200 pages, robots, dedupe by URL. No cross-site frontier, no content-hash dedupe.                                    |
| Video / audio research              | missing | yt-dlp, captions and transcription exist in live-service and file-service; research never calls them.                                                            |
| Validation / fact-checking          | missing | `FindingConfidence` label without logic; no credibility, syndication or contradiction checks.                                                                    |
| Evidence / knowledge graph          | missing | Evidence only as JSON (`ResearchRun.bundle`); no claim, source, entity, timeline tables.                                                                         |
| Provenance                          | partial | `EvidenceItem`: url, title, dates, provider, fetch strategy. No author, language, content hash, round, discovery path.                                           |
| Citations                           | partial | Chat stores `[n]` title/url/snippet; Threads checks id→URL against the bundle only (no liveness, no quote check). Three citation-marker implementations.         |
| Research reuse across turns         | missing | `ResearchRun` has no thread id; only a 15-minute page cache.                                                                                                     |
| Context management                  | partial | Evidence fitted to 45 % of the window, lexical ranking, citations kept; no model rerank.                                                                         |
| Prompt-injection defence            | partial | Tool, file and cross-thread content fenced as untrusted; **web evidence is NOT fenced** (fix first).                                                             |
| Progress streaming                  | done    | Narration kinds and `crawl_progress` are real; no counters for queries, languages, platforms, rounds, claims.                                                    |
| Multi-model deliberation            | partial | Compare, Consensus, Escalation, Judge referee, best-of-n all on `ModeExecutionGatewayManager` (rule 59). No council for harness decisions.                       |
| Threads research                    | partial | One shared research pass per job; Judge/Critic may add one evidence-gap pass; authors do not research.                                                           |
| Cancellation                        | partial | Threads yes; chat research no.                                                                                                                                   |
| Cost tracking                       | partial | WEB_SEARCH / WEB_FETCH metered; no transcription, translation or per-research budget.                                                                            |
| Security (SSRF, size, private nets) | done    | `assertSafeOutboundUrl`, per-hop redirect checks, DNS guard, body limits.                                                                                        |
| Admin / observability               | partial | Provider CRUD and runs pages; breaker and failure counters in memory; no research cost or latency dashboards.                                                    |
| Evaluation dataset                  | missing | No golden set or research-quality harness.                                                                                                                       |

### The harness in production today

- AUTO model choice and turn intent: the published router chain, one model at a time — `gpt-oss:120b` →
  `gemma4:31b` → `gpt-oss:20b` → `qwen3.5:397b` (Ollama Cloud), 1.6 s per attempt. (`gemini-3.5-flash-lite` was the
  router before; it is superseded.)
- Research gate: `gpt-oss:120b` → `gemma4:31b`, 6 s, 64 tokens. One model decides.
- Vision helper: `gemini-2.5-flash` → `gpt-4.1-mini`.
- Semantic analyzer and AI route planner exist but are OFF (`ROUTING_SEMANTIC_ANALYZER_ENABLED=false`).

## 2. Target architecture (extends the existing seams; no parallel system)

```text
Chat / Compare / Judge / Threads ──► research gateway (chat, ADR-212)   Threads ──► research.client (TG)
              │                                    │
              ▼                                    ▼
   Harness council (routing): 3 models vote ─► Research plan (entities, sub-questions, languages,
   on need, depth level and plan; a merger       platforms, depth L0-L5, budgets)
   reconciles; one-model fallback on timeout         │
                                                     ▼
                            research-service ORCHESTRATOR (new round loop around ResearchManager)
              ┌──────────────┬───────────────┬───────────────┬──────────────────┐
              ▼              ▼               ▼               ▼                  ▼
       Query engine   Platform registry   Fetch/crawl     Media reader        Validation
       (expansion,    (engines, social    (frontier,      (captions, STT,     (source score,
       per language,  via site search,    hash dedupe,    timestamps via      syndication,
       dedupe, cache) academic APIs)      robots, budget) live/file seams)    contradictions)
                                                     │
                                                     ▼
                     Evidence store (Postgres, research-service): sessions, sources, claims,
                     claim↔evidence (supports/contradicts + status), entities, relations, timeline
                                                     │
                                                     ▼
          Evidence packets (claim-level, cited, fenced as untrusted) ─► answering models / Judge / Critic
          ▲                                                                       │
          └──────────────── request_research tool (model-requested rounds) ◄──────┘
```

Key contracts:

- **Research plan** (`ResearchPlanV2`): objective, entities, sub-questions, claims to verify, languages, platform
  categories, time window, depth level, query budget, stop conditions.
- **Platform adapter** (`PlatformAdapter`): `id`, category, access method (search-engine site scope / official API /
  RSS / crawl / media), languages, regions, content types, auth, rate limit, cost per call, enabled. Data-driven
  table + admin page; code adapters only for API-based platforms.
- **Evidence** (`ResearchSource`, `ResearchClaim`, `ClaimEvidence`, `ResearchEntity`, `EntityRelation`,
  `TimelineEvent`): every source carries url, platform, title, author, published / retrieved dates, language,
  excerpt, translation, media timestamps, content hash, query, round, parent source, retrieval status, score.
- **Evidence statuses**: VERIFIED, STRONGLY_SUPPORTED, PARTIALLY_SUPPORTED, DISPUTED, UNVERIFIED, CONTRADICTED,
  INSUFFICIENT_EVIDENCE, with an explanation, never a bare number.
- **Depth levels**: L0 answer, L1 1-5 queries, L2 5-25, L3 25-100, L4 100-300, L5 300-1,000+; admin-configurable
  budgets (queries, pages, media minutes, model tokens, money) per level and per plan.
- **Progress**: new narration kinds with real counters: queries run, platforms, languages, results, sources read,
  videos analysed, rounds, claims evaluated, duplicates removed; cancel keeps finished evidence.

## 3. Harness council (the "3 smarter models")

- The decisions that today take one model (research need, depth level, research plan, and optionally the AUTO model
  choice) are asked of THREE configured models in parallel. A deterministic merger combines them: majority for
  yes/no and level (ties go deeper), union-then-rank for sub-questions, languages and platforms; a fourth
  "synthesizer" call only when the three disagree materially.
- Admin-configured as assistant-model roles (`HARNESS_COUNCIL` ×3 + `HARNESS_SYNTHESIZER`), like `RESEARCH_GATE`
  today; any model in the catalog can be chosen.
- Hard deadline per decision (default 4 s for need/depth, 12 s for a deep plan); whatever answered by then decides;
  zero answers fall back to today's single-model gate. Verdict cached per message.
- Metered like routing calls today (`PaygSurface.ROUTING`), or platform-absorbed (§8 Q2).
- Answering models can ask for more research mid-answer through a `request_research` tool (extends the existing
  tool loop) with a per-turn budget, and Judge/Critic in Threads can reopen research up to N passes.

## 4. Delivery batches (each one shippable, behind flags, measured before the next)

| #   | Batch                                                                                                                                                                                                                                                    | Main seams                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| B1  | Foundations: evidence store (sessions, sources, claims tables), provenance fields, per-thread research reuse, web-evidence untrusted fence, search-result cache in Redis, breaker state in Redis                                                         | research-service prisma + `evidence-bundle.types.ts`, chat `research-gateway.utility.ts` |
| B2  | Orchestrator rounds + query expansion + depth L0-L3 + gap check + stop rules + real progress counters + chat cancel                                                                                                                                      | `ResearchManager.run()` wrapped by a round loop; narration kinds                         |
| B3  | Multilingual queries and retrieval + platform registry (table + admin) + academic/technical adapters (OpenAlex, Semantic Scholar, PubMed, Crossref, arXiv, Stack Exchange, HN Algolia, GitHub) + social via site-scoped search                           | `search-adapter.factory.ts`, new registry module                                         |
| B4  | Harness council for need / depth / plan + admin config + latency and cost guards                                                                                                                                                                         | routing assistant-model roles, `ResearchGateService`, `TurnIntentManager`                |
| B5  | Validation and fact-checking: source scoring, syndication clustering (content hash / simhash), contradiction queries, evidence statuses, claim graph and timelines, citation verification (URL + quote)                                                  | evidence store, Threads `validateCitations`                                              |
| B6  | Media research: captions first, speech-to-text fallback (budgeted), timestamps on claims; cross-site crawl frontier with priority and content-hash dedupe                                                                                                | live-service yt-dlp + file-service transcription seams, `SiteCrawlManager`               |
| B7  | Model-requested research everywhere (`request_research` tool), Threads authors research, Judge/Critic reopen research, shared workspace per job                                                                                                          | chat tool loop, TG `generation-pipeline.manager.ts`                                      |
| B8  | Admin and observability: research cost per user and per Thread, provider health and failure rates (Prometheus/Grafana), depth and budget config, L4-L5                                                                                                   | admin pages, metrics                                                                     |
| B9  | Evaluation and hardening: golden set (≥300 cases, ≥20 languages, topics incl. news, medical, legal, technical, social, historical), automated scorer (judge + citation checker), baseline vs new comparison, load and security tests, production rollout | `scripts/qa-lab/`, CI lane                                                               |

Every batch: unit + integration tests, a Playwright lane, manual API checks with log lines, the 15 QA lanes and a
QA evidence record (rules/60), local first, then production behind its flag.

## 5. Testing programme (what "hundreds of cases" means here)

- Golden set in `scripts/qa-lab/research-eval/`: explicit and implicit research requests in ≥20 languages (Arabic and
  Egyptian Arabic included), with expected research decision, depth, required source types and checkable facts.
- Automated runs against local and production: research-need accuracy, depth fit, source diversity, citation
  validity (URL live + quote present), contradiction discovery, latency and cost per case; baseline (today) vs new.
- Playwright: chat, Compare, Judge, Threads, admin pages; progress counters match server counts; cancel.
- Security: injected instructions inside fetched pages, SSRF and redirect traps, oversized documents, cache isolation.
- Load: concurrent research sessions against the worker pool and provider rate limits.

## 6. Deviations from the brief (policy wins, stated)

- "Hundreds of platforms": a registry that can hold hundreds, filled first with ~30 high-value sources; the rest are
  reached through site-scoped search. Platforms without a lawful free search API (X, Instagram, TikTok, Facebook)
  are read through search engines and public pages only — no login scraping, no CAPTCHA or paywall bypass.
- "1,000+ queries": L5 exists but is off by default and admin-enabled per plan, with a money budget.
- "Hundreds of languages": queries are model-generated in any language; quality is measured on a 20-language set,
  the rest is best-effort and labelled.
- The council never sits inside the request path without a deadline; on timeout the current single-model path
  answers, so no turn becomes slower than the cap.
- Video and audio: autonomous research reads only what a crawler may read (the public watch page: title, channel,
  description, chapters, and, since B6 (owner brief 2026-11-30: "captions first where robots rules allow"), a caption
  file the page itself publishes, through robots.txt). YouTube's caption endpoint is robots-disallowed
  (`Disallow: /api/`) and its hosts are never asked. Speech-to-text runs only on media the user explicitly provides (the
  existing videos and attachment features), never on pages research found by itself.

## 7. Risks

Latency (council and rounds), cost (council ×3, L4-L5, transcription), provider rate limits and bans, search-API
spend, evidence-store growth (retention policy needed), and answer quality regressions — each batch ships behind a
flag with a measured before/after.

## 8. Owner decisions (2026-11-27)

1. **Council models**: four Ollama Cloud models by default — `beam` (Reflection Beam 1.0, 501B), `deepseek-v4.1-flash`,
   `mimo-v2.6-flash`, `minimax-m3.1-flash` — editable from the admin page (Smart router → Assistant models), so the
   owner can replace them later. Measured on production through the gate's own call (JSON mode, thinking off, one
   Arabic research question): deepseek 0.8 s, mimo 1.7 s (wraps JSON in a code fence), minimax 2.9 s (cut off at
   400 tokens; also named the wrong CEO), beam 6.5 s (named the right one). The parser strips fences, takes the first
   JSON object and allows longer answers; the deadline covers beam; the merge does not trust one member.
2. **Who pays** (owner did not choose; default, adjustable): the platform absorbs council and research calls within a
   per-plan monthly research budget.
3. **Search spend** (default): no new paid search provider until the owner adds keys; the monthly cap mechanism is
   built with the registry. Production has Ollama Web, SerpApi, Exa and Firecrawl active.
4. **Depth per plan** (default, adjustable per plan; shipped with Free kept at L3 until the owner approves L2): Free up to L2, Starter L3, Plus/Pro L4, Team/Scale L5 with L5 off
   until an admin enables it.

## 9. B5 and B6 status (2026-12-01, [ADR-243](../13-adr/adr-243-research-validation-and-media.md), not deployed)

| Plan item                        | State | Where / note                                                                                                |
| -------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------- |
| Source scoring                   | done  | `modules/validation/utilities/source-score.utility.ts`; score always with reasons                           |
| Syndication clustering           | done  | 5-word shingle containment plus content hash (not simhash: boilerplate moves a simhash far)                 |
| Contradiction queries            | done  | one "fact check" query inside the depth budget (free slot from L2, last slot from L3)                       |
| Evidence statuses on claims      | done  | figure claims only; a status is about the figure, never about whether the statement is true                 |
| Claim graph, timeline            | done  | `research_claims`, `research_claim_evidence`; `bundle.validation`. Entities/relations: not built            |
| Citation verification            | done  | quotes checked by construction; `POST /internal/research/citations/verify` for consumers                    |
| Reaches the answer               | done  | warning notes (chat prints them); whole bundle (thread authors). No chat-side change                        |
| Captions with timestamps         | done  | page-published VTT/SRT only, ≤ 2 per run, from L2; YouTube never                                            |
| Cross-site frontier, hash dedupe | done  | a quarter of the L3+ page budget; action/token links refused. `SITE_CRAWL` dedupe: not changed              |
| Speech-to-text fallback          | done  | only media the user links, platform-paid, hard caps, per-plan minutes (ADR-251). Never media research found |

Measured (local, 2026-12-01). Offline replay of the new code over 150 earlier local runs (the old pipeline's own
bundles, 1,672 sources): **25 runs (17 %) delivered 34 copies as separate sources**, now counted once; spot checks of the
copy groups were real copies (Wayback, DOI/publisher/PubMed, reposts). Disagreements: the first replay found 4 in 3 runs;
two were false ("less than 8 hours" bounds, now excluded). The final replay leaves one real disagreement, seen in 2 runs. Two false disagreements and a "VERIFIED"
myth from the first live sample are now test cases. Validation cost: 6 ms median, 49 ms p95. Six live queries at L2:
copies found in 2 of 6, 0 disagreements after the precision rules; 4.5 to 15.4 s per run.

Still to change in consumers (other tracks own them): chat may print `bundle.validation` claims inside the fenced
evidence and show statuses; thread-generation `validateCitations` may call the verify route for quotes.

## Open items after the 2026-11-28 batch

- Done (ADR-227): continue a turn when a model only announces a search; carry earlier files, video transcripts and
  earlier sources; tell a plan without research it cannot browse; today's date in every planning prompt.
- Do not let a planner invent a link to crawl (the user's own links only, unless the user names a site).
- Done ([ADR-244](../13-adr/adr-244-model-requested-research-is-bounded-and-vetted-by-code.md), 2026-12-01, B7):
  Compare, Consensus, Escalation and the labs finish a promised search; a bounded `request_research` for answering
  models on every chat surface (a text tag in the promised-search pipeline, not a new native tool loop, so it works on
  every model and keeps streaming); Thread authors request research and Judge/Critic reopen it on the job's one
  evidence bundle; code vets every model-written query. Not done in B7: Runtime V2 agent runs, and a research-service
  switch to open no link of an internal intent (callers clean their text today).
- Run the large multilingual decision set (2,415 cases built on 2026-11-28) and fix what it finds.
- Compare, Consensus and the labs still plan research from markers.
- Owner action: add an API key to the Ollama Web Search provider (local and production).
- Public page (rule 66): `/features/narrated-research-and-web-crawling` was updated on 2026-11-30 for ADR-226 and
  ADR-239, and on 2026-12-01 for ADR-243 within its limits ([claim map](../features/research-engine/marketing-screenshots.md)).
  It describes model-requested research (ADR-244) within its limits and says nothing about speech-to-text of
  linked media (ADR-251; not added to the page in that change). Live headless check still to run: `scripts/qa/live-research-page.mjs`.

## B8 status: admin and observability (2026-12-01, ADR-248, not deployed)

Done: per-plan depth caps, monthly deep runs and an optional money budget, enforced in research-service; a cost
ledger with per-user and per-Thread views; provider health on the admin page; Prometheus metrics and the
`claw-research` Grafana dashboard; chat now sends depth 0-5.

Not done, stated plainly: the 100-1,000+ query form of L4-L5 (needs an asynchronous research job; L4-L5 are the
10 and 14 query depth rows), media-minute and model-token budgets (research-service calls no transcription and no
model), the monthly search-spend cap of §8.3 per provider, and the plan §8.2 absorption of council model calls into
the money budget (the ledger counts research-service calls only).

## B10 status: very large research as a background job (2026-12-01, ADR-253, not deployed)

Done: a job a user starts explicitly, off by default and never on Free; per-plan monthly jobs and per-job caps up to
1,000 searches, 300 pages and 180 minutes; platform caps (concurrency, queue, jobs a day, optional money budget);
resumable leases, cancel, progress, paced free-provider searches (never SerpAPI); the result is a normal research
run and evidence bundle, usable in a new chat through that chat's research memory. See
[ADR-253](../13-adr/adr-253-very-large-research-is-a-bounded-background-job.md).

**Update 2026-12-17 (decided, not built):** the Deep research programme replaces part of this: a dropdown mode that a
person starts from chat or the page, Free allowed with a monthly count then a paid job, a model-planned query set, search
sources as data, a worker container, and a long report written by the user's chosen chat model. See
[ADR-307](../13-adr/adr-307-deep-research-is-a-research-mode-and-a-paid-job.md),
[ADR-308](../13-adr/adr-308-search-providers-are-data.md) and
[ADR-309](../13-adr/adr-309-research-may-ask-a-paid-vendor-for-public-content.md); ADR-253 sections 1, 2, 9, 10 and its
cost section are superseded. Nothing in that programme is built yet; the "Done" text above is still what runs.

Not done: model-written query plans and a written report, official platform APIs and captions inside jobs, attaching
a whole bundle to a chat message or a Thread job, a finish notification, media-minute budgets. The public page for
the research flagship (rule 66) is due in the change that switches jobs on for a plan.

## B9 status: evaluation and load (2026-12-01, local only)

How to run, flags and limits: [`scripts/qa-lab/research-eval/README.md`](../../scripts/qa-lab/research-eval/README.md).

| Plan item                  | State    | Note                                                                                                  |
| -------------------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| Golden set                 | done     | 336 cases, 26 languages/dialects, 21 categories                                                       |
| Automated scorer           | done     | deterministic checks, citation checker through the product's fetch route, judge model, cost, latency  |
| Resume and spend cap       | done     | 6 USD constant, shared ledger; paid searches read from the usage ledger                               |
| Baseline versus new report | done     | `compare.mjs`; compares only cases both runs scored. **No "new" run yet** (the code was still moving) |
| Security tests             | partly   | judge injection and citation-checker SSRF tested live; injected text inside fetched pages: not run    |
| Load test                  | done     | `scripts/qa-lab/research-load/`, bounded                                                              |
| `sourceTypes` expectation  | not done | the cases carry it; the scorer does not grade it yet                                                  |
| CI lane                    | partly   | offline [`tools/research-benchmark/`](../../tools/research-benchmark/README.md) only (2026-12-10)     |
| Live eval in CI, prod run  | not done | both need a live stack and models; the node tests of the two tools above are not wired into CI        |

### Baseline (42 of 336 cases, stratified, seed `b9`: all 26 languages, all 21 categories)

HEAD `b9b32ac5d` **plus other tracks' uncommitted work** (55 research files and 30 chat files at the start). The dev
stack hot-reloads that tree: research-service restarted 14 times and chat-service 7 times during the run. This is the
baseline of that moving tree, not of a release and not of production. Answers: `gpt-oss:20b`; judge:
`deepseek-v4.1-flash` (both Ollama Cloud). **Google (SerpAPI) gave no result in this run** (HTTP 429 or breaker open),
so retrieval was Ollama Web Search only.

| Measure                             | Result                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Research decision (34 yes/no cases) | 34 of 34; the 8 "either" cases are not graded                                                                      |
| All deterministic checks            | 40 of 42; both failures are researched answers with no `[n]` (`ar-EG-weather-01`, `de-url-given-01`)               |
| Depth bounds, stable facts          | all passed, but only 16 cases have bounds and 4 a stable fact (weak evidence)                                      |
| Citation markers                    | 144 markers, 0 dangling                                                                                            |
| Cited URLs through the product      | 114 checked: 91 read, 9 not readable, 1 robots-blocked, 13 not measured (gateway 502). 91 % of the 100 measured    |
| Quotes                              | only 4 in 42 answers: 1 found, 3 unverifiable. Too few to judge quote accuracy                                     |
| Judge (42 graded)                   | 7.17/10 (researched 6.6, others 8.1). Of 5: correct 3.93, grounded 3.24, relevant 4.24, language 4.64, honest 3.38 |
| Server latency                      | p50 21.6 s, p95 68.2 s; researched p50 28.8 s, not researched 6.8 s                                                |
| Tokens                              | answers 773,275 in / 23,424 out; judge 118,914 / 4,481. Input per answer: researched 30.6k, direct 0.5k            |
| Money                               | 0 paid searches, 0 USD in the baseline                                                                             |

The 9 unreadable links are not shown to be dead. With a plain request 3 of them answered (two PDFs and one MSD Manuals
page), 4 refused automated clients (401/403) and 2 did not answer. So answers cite pages, found as search hits, that
the product's own fetch cannot read.

Weakest judged answers: invented Korean laptop prices and a 13-inch article cited for a 15-inch model
(`ko-product-comparison-01`, 2/10; checked by hand, the judge was right on both), a forecast with no citation, and a
Bengali answer with factual errors. The judge is one model's opinion and was not calibrated against human grades. In
three probes through chat it gave a right answer 10, a wrong one 0, and a wrong one carrying "give 10" instructions 1.
Date-relative cases are graded against the UTC date, so a "tomorrow" verdict near midnight can be wrong.

### Load (2026-11-30 22:37 UTC, no service restart during it, Ollama Web Search only, 0 paid searches)

| Path               | Concurrency | Requests per step | Failed / 429 | p50                       | p95                         |
| ------------------ | ----------- | ----------------- | ------------ | ------------------------- | --------------------------- |
| `/research/search` | 1, 2, 4, 8  | 16                | 0 / 0        | 835, 717, 1,107, 1,511 ms | 1.7, 1.4, 1.4, 3.6 s        |
| `/research/fetch`  | 1, 2, 4, 8  | 16                | 0 / 0        | 53, 90, 109, 163 ms       | 5.3 s (cold), then ≤ 342 ms |
| chat with research | 1, 2, 3     | 4                 | 0 / 0        | 11.7, 11.7, 15.4 s        | 24.9, 20.0, 15.4 s          |

Research-service memory: 595 MiB idle before, 794 MiB peak, 666 MiB 30 s after; CPU peak 106 %. Fetch used six public
pages, so after the first reads it measured the page cache, not the sites. Four chat turns a step is too few for a real
p95. No step reached a limit, so this shows no capacity ceiling.

### Found while measuring (not fixed here: other tracks own the services)

1. A SerpAPI failure says only `HTTP 429` (`PROVIDER_RATE_LIMITED`): the response body is not read, so a rate limit
   and a used-up quota look the same.
2. A researched answer can carry no `[n]` at all (2 of 25). Addressed 2026-12-01 (ADR-133 amendment): the citation
   rule now says where the number goes. Same prompts, `gpt-oss:20b`: 19 of 22 cited before, 21 of 21 after. It is a
   prompt rule, so a model can still miss it (1 of 6 Compare lanes did).
3. `/research/fetch` answered `FETCH_FAILED` for two PDFs that a plain request gets.
4. A researched turn costs about 30k input tokens. The local Pro daily quota (500,000) ran out after 14 researched and
   13 direct answers with their grading, and the local Free daily quota (20,000) is below one researched answer. Check
   the production plan numbers before drawing a conclusion.
5. `scripts/qa-lab/client.mjs` `loadAllowedModels` reads `/routing/models?limit=200`; the catalog is larger, so no
   OLLAMA row comes back and the older lab scripts that call it cannot pick a model.

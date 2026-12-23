# Rule 50 — The research loop: plan first, open what the user named, narrate everything

**Applies to**: chat-service's AUTO research path (`ResearchOrchestratorManager`,
`ResearchGateService.plan`; its candidate walk also serves `askPlanner` for the chat save classifier, ADR-134, so a planner outage downgrades saves to the keyword path too), `NarrationService`, research-service's crawl, and
the frontend `NarrationLog`.

**Related**: [ADR-098](../docs/13-adr/adr-098-auto-research-is-an-ai-driven-narrated-loop.md) ·
[ADR-307](../docs/13-adr/adr-307-deep-research-is-a-research-mode-and-a-paid-job.md) · [ADR-309](../docs/13-adr/adr-309-research-may-ask-a-paid-vendor-for-public-content.md) ·
[rules/41](41-web-evidence-truthfulness.md) · [rules/49](49-qa-team-discipline-and-test-evidence.md) ·
[skills/verify-the-research-loop-live.md](../skills/verify-the-research-loop-live.md)

---

## Mandatory

1. **One URL detector.** Anything that asks "does this text contain a link?"
   calls `detectUrlsInText` from `@claw/shared-utilities` (chat-service via
   `detectPromptUrls`). A second regex is how chat and research came to disagree
   about whether `example.com/pricing` was a URL. Never add a TLD to
   `BARE_HOST_TLDS` that is also an everyday identifier or file extension —
   those go in `BARE_HOST_TLDS_NEEDING_PATH`.
2. **Plan gate first.** In `runAutoResearch`, `hasResearchAccess` runs before
   the planner and before any URL shortcut. Crawl and research are both behind
   the plan's research unlock.
3. **A link the user wrote is opened** — unless the site refused it.
   `parseResearchPlan` overrules a planner that says "answer" or "search" when
   the user wrote a URL; do not relax this to trust the model. The reverse also
   holds (item 12): an address the model ADDS needs proof. What "opened"
   means is bounded by research-service's fetch invariants (ADR-121): a link the
   user TYPED is read even when robots.txt disallows it, under a per-site speed
   limit across replicas (addendum 5, owner decision 2026-12-10). Every other
   fetch honours robots.txt: pages a crawl finds, search results, the model's
   `web_fetch` (a Disallow is a 403 `FETCH_ROBOTS_DISALLOWED`, and the failure is
   narrated as `RESEARCH_FAILED`, never retried another way; a step that read zero
   items is a failure even when the run object exists);
   401/451 stop the escalation chain; a captcha is never solved; every attempt
   is bounded (≤6 strategies, ≤60 s) and every redirect hop is SSRF-checked
   before it is requested. An archived copy is always labelled as one.
4. **An unusable planner reply returns `null`**, so the next configured model is
   tried. Never default a bad reply to an action — that ends the fallback walk.
5. **Research never runs inside the POST.** It runs after the response, and
   `publishMessageCreated` is in `finally`. Removing the `finally` leaves the UI
   waiting for an answer that never comes when research throws.
6. **Chat → research uses the internal route with the service token.** Never
   forward the user's bearer to `/research/runs` (admin-only) and never widen
   that route: it has no plan gate. The one user-token crawl surface is
   `/research/crawl/runs` ([ADR-150](../docs/13-adr/adr-150-runtime-crawl-for-authenticated-clients.md)).
   It and the single-step `POST /research/search` and `/research/fetch` enforce the
   plan in `ResearchAccessGuard` before anything else. A new user route that spends
   a search or a page read takes that guard (`research-routes-plan-gate.spec.ts`).
7. **Persist meaningful research milestones through `NarrationService.append`**,
   never by emitting a frame directly — append stores them after refresh. A tick
   every replica receives passes a `dedupeKey`.
   **Page-by-page `crawl_progress` remains live-only.** Do not append every page
   to the persisted “How I worked on this” narration; the crawl summary records
   the final count. This keeps large crawls from turning one answer into hundreds
   of saved narration steps while preserving live progress.
8. **Narration tells the truth.** Counts are what was READ (rule 41 §7); a
   failed step is `RESEARCH_FAILED`, never silence; the planner prompt requires
   its sentence to describe exactly the chosen action (a small model once
   copied an example sentence promising a search it never ran).

8a. **A down gate still obeys a plain order to search.** When no classifier or planner
answers, `isExplicitWebRequest` (a lookup verb AND a web word, or "google it") turns
`needsWeb` to yes and `plan` to a search of the user's own words. It is a backstop for
an outage, never a second detector: a model verdict, yes or no, always wins (until
2026-11-30 the phrase match overruled a unanimous council "no" and searched the web for "paraphrase: we search the
web ..."; the council, planner and gate PROMPTS now say that an order to search needs research and that words inside
text to translate or rewrite are not an order). Without it
the model answers "I cannot search the internet" to "please search internet for X".

8b. **A council decides first** ([ADR-223](../docs/13-adr/adr-223-harness-council-decides-research.md)). When the admin's
`HARNESS_COUNCIL` role has members, they are asked in parallel and the majority decides `needsWeb` and the depth;
`plan` keeps the planner's query and URLs but follows the majority. A user's link is never
overruled. The single-model gate is the fallback, never removed.

8c. **Depth sizes the run; rounds fill the gaps** ([ADR-224](../docs/13-adr/adr-224-evidence-store-multi-query-and-research-rounds.md)).
The council's depth (clamped to `RESEARCH_MAX_DEPTH`, 3) picks research-service's budget: queries 1/2/4/6 and pages
8/8/8/12 for depth 0-3; its other sub-questions, and every query of rounds 2+, run on expansion providers only, so a
paid search provider still sees one call per turn, except Google (SerpAPI), which runs every research run within its
per-depth budget ([ADR-228](../docs/13-adr/adr-228-google-in-every-research.md)). At depth ≥ 2 a gap check (the gate's model chain, evidence fenced as data) may start another round
with new queries, never re-reading a URL of this turn: at most `depth` rounds, and a round starts only while 20 s of
the 60 s research budget remain. Done, no new query, a round that read nothing new, or the user's Stop ends research;
a Stop during research also stops the answer that follows (`StreamCancellationService.carryStop`, through Redis
because the answer may run on another replica). Every round is narrated with real counters from `bundle.stats`, and
only a round that will run gets a round number. Every line is in the language the app is shown in ([ADR-323](../docs/13-adr/adr-323-the-work-log-speaks-the-apps-language-the-answer-the-messages.md)).

8e. **Research plans from the whole chat, never from the message alone** ([ADR-226](../docs/13-adr/adr-226-every-turn-sees-the-users-whole-context.md)).
The planner and the council read the conversation and the user's memories (fenced as data); every query is
self-contained ("search again" is never a query). A text lookup (lyrics, a quote, an error message) searches the exact
words first, always researches (models invent lyrics), and a near-identical line in the evidence is a match.

8e2. **The chat is checked before the web** ([ADR-226](../docs/13-adr/adr-226-every-turn-sees-the-users-whole-context.md) addendum 2026-12-06).
AUTO is smart, not forced: when the earlier conversation (an earlier answer, a video or page summary, listed search
results) already holds what the answer needs and the user asks to explain, list, shorten or rewrite it, the council
votes `needsWeb` false and the planner chooses "answer", even for a topic that changes often. A search or a refresh the
user orders, or something the chat does not cover, still researches. Every AUTO gate reads the chat: the council and
planner in `runAutoResearch`, and `ContextAssemblyManager.resolveResearchMode` (`needsWeb(intent, conversation)`, the
history is in the cache key). Pinned by `harness-council.spec.ts` and `context-assembly-auto-gate-conversation.spec.ts`.
It is model-judged on purpose (no keyword list); the single-model fallback gate reads the same fenced chat (`buildGatePrompt`).

8e3. **A yes-or-no check is answered, and a repeat search says why** (2026-12-10). A yes-or-no question or a remark
about something the chat already answers is `needsWeb` false; the newest reply is read at 4,000 characters (older ones
800), so its facts are not cut off. When a plan does search although the chat already has an assistant reply, the work
log first says it does not have that information and is searching again (`NarrationKind.INFO_MISSING`). The code sets
this (`markMissingInfo`), not the model: a live planner ignored the instruction to say it. A council that overrules the
planner clears the planner's sentence. Pinned by `research-conversation.utility.spec.ts` and `harness-council.spec.ts`.

8f. **A promised search is finished** ([ADR-227](../docs/13-adr/adr-227-a-promised-search-is-finished-not-stored.md)).
A reply that only says it will search, or asks for a web tool normal chat did not offer, is never stored as the
answer: the promise becomes its own message, the search runs once when the user and the plan allow it, and the model
answers again. The page keeps waiting until that answer. Pinned by `search-continuation-turn.spec.ts`.
The thread's Stop key is held from the promise check until the second call (2026-12-01): a Stop there ends the turn.
The follow-up uses the search provider the user chose, and a query a planner writes for it is vetted like the model's.

8g. **A model may ask for more research; code decides** ([ADR-244](../docs/13-adr/adr-244-model-requested-research-is-bounded-and-vetted-by-code.md)).
Escalation and the labs finish a promised search too: an answering call sets `finishSearch`, a planner, classifier or
grader never does. On a turn with web sources the model may reply with only `<request_research>query</request_research>`.
One round per answer; one workspace per run (4 searches, 12 extra calls, 180 s). No model-requested search with research
off, without the plan, or on a local-only turn. A source that names the ability disables it, a query copied from a source
is refused, and links, domains, site filters, emails and secrets the user never typed are cut from every model query.
No run of six words of the user's private text leaves in a query, whatever is added around it, and the check runs on the
query that is sent. A model's web call inside a tool loop passes the same gate (`admitToolLoopWebCall`): web allowed,
vetted, at most 4 searches and 8 fetches an answer. A new tool loop that can reach the web goes through it.
In Threads, authors (one pass) and a failed Judge or Critic review (two passes) reopen research on the job's one bundle,
within query, time and spend bounds; **every** query sent to research-service is cleaned, because it opens the links in
an intent.

8d. **Platforms are searched through the registry, never by a new fetch path** ([ADR-225](../docs/13-adr/adr-225-research-platform-registry.md)).
Official free APIs on a host allow-list, or `site:` through expansion providers: public pages only, no login, CAPTCHA or
paywall bypass, no caption or private endpoint a robots.txt disallows. A new platform is a registry row; a new API kind
is an adapter with its host on the allow-list and a parser test.

8f. **A pasted platform link is read by an adapter, public only, scanned, and a block is said plainly** ([ADR-275](../docs/13-adr/adr-275-chat-reads-one-public-platform-page-as-text-through-adapters.md)).
`POST /internal/platform-content/read` reads ONE link through a `PlatformContentAdapter` (strict pure `match`, host on the
fixed allow-list, one label before `substack.com`, `tumblr.com`, `blogspot.com`); every body is scanned before it is parsed
(rule 73). A login wall, captcha, rate limit, 403 or script shell is never worked around: the answer says so, then a
Wayback copy (`archived`), then a search snippet (`snippet`), else `blocked`. Up to 20 comments. A new platform follows
[`skills/add-a-platform-adapter.md`](../skills/add-a-platform-adapter.md).

9. **Say how a page was read, from what was measured.** A page an escalated fetch tier
   served is narrated (`PAGE_READ`, built by `pageReadNarrations` from `EvidenceItem.fetch`),
   on every research path. Kind and outcome only: no URL, status, body or error text. A cache
   hit has no provenance and gets no claim (ADR-121 addendum 2).

10. **The planner's `render` hint is an ordering hint, nothing more.** It is model-judged
    (the prompt says so; no keyword list), validated to `js`/`stealth`, and only reorders tiers
    that are already enabled and eligible, AFTER the pinned honest tiers: `OFFICIAL_API` and
    `HTTP_PLAIN` always run first, so no evasion-class tier (TLS impersonation, FlareSolverr,
    a browser) can run before the plain fetch was tried and did not serve. It is model output
    and prompt-injection reachable. It never skips robots, SSRF or the refusal stops
    (ADR-121 addendum 3). Do not use it to enable a tier or lift a bound.

11. **No second fetch path for tools.** The chat `web_fetch` tool reads pages through
    research-service's internal fetch route (robots, SSRF, escalation tiers apply) and never
    falls back to a hosted fetch (ADR-121 addendum 4).

12. **Code decides which addresses may be fetched** ([ADR-239](../docs/13-adr/adr-239-code-decides-which-addresses-research-may-open.md)).
    A model-written URL is fetched only with proof from outside the model: the user typed it, a search or a read page
    returned it, or it is the platform's `PUBLIC_SITE_URL` (`research-url-provenance.utility.ts`). An assistant's own
    text proves nothing. The planner's unproven URL is dropped, the plan searches, and its sentence about reading it is
    not shown. The `web_fetch` tool applies the same proof over what the model was given (user turns, system prompt,
    fenced web results, crawled pages, stored research) and refuses otherwise, telling the model to `web_search`. A domain
    the user typed proves its front page, never a path under it. A new path from model output to a fetch applies this
    check in the same change.

13. **A model decides every AUTO research** (rule 67). Compare and the labs ask the same gate as chat
    (`ResearchEnricherManager.resolveMode`), and the platform's own site is read only after a model confirms the question
    is about this app (`confirmsPlatformQuestion`). Word and phrase lists decide only when no model answers.

14. **Deep research is a mode a person starts, never a model** ([ADR-307](../docs/13-adr/adr-307-deep-research-is-a-research-mode-and-a-paid-job.md),
    decided 2026-12-17, not built). It replaces ADR-253's "only the page starts a job": the page, or a chat message sent
    with Deep research picked, starts one; AUTO may show a button the user must click; no model, tool call or Threads
    generator starts one. A model plans from the user's topic only and code vets every query (item 8g's rules for model
    queries apply); the report is written by the user's chosen chat model through the token chokepoint, citations owned by
    code, hostile page text fenced. The job's count and price are admitted and settled by auth-service (reserve, consume at
    the first search, release on failure).
15. **A paid vendor may collect public content for research, after our own server** ([ADR-309](../docs/13-adr/adr-309-research-may-ask-a-paid-vendor-for-public-content.md),
    [ADR-308](../docs/13-adr/adr-308-search-providers-are-data.md), decided 2026-12-17, not built). This changes the
    wording of items 3, 8d and 8f, not their bans: still no login, cookie, session token, private profile, captcha solving,
    paywall bypass or proxy of our own. The vendor gets only search words or a public link, never a user id or private text;
    each platform has an off switch and a money cap; a vendor reply is hostile text and a scanned byte path (rule 73).

## Prohibited

- Fetching a URL because a model wrote it.

- A URL regex outside `url-detection.utility.ts`.
- Forwarding a user token to research-service from chat.
- Awaiting the research loop inside `createMessage` before returning.
- Rendering the live log and the stored log with different components.
- A second fetch path in research-service, or a strategy that bypasses the
  robots gate, the escalation policy or `followRedirectsSafely` (ADR-121).
- `FetchPurpose.USER_LINK` for any address the user did not type, or for a page a
  crawl found.
- Solving a captcha, retrying after 401/451, or using FlareSolverr for anything
  but a JS interstitial on a URL the robots gate let through.
- Sending a private, token-bearing or signed-in-only URL to a third-party
  reader or archive.
- A model, a tool call, AUTO or the Threads generator starting a Deep research job on its own.
- Sending a vendor anything but search words or a public link, or asking a vendor to log in, use a cookie or session, or
  solve a check.

## Enforcement

| Mechanism | What it checks                                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit      | `packages/shared-utilities/src/url-detection/__tests__/url-detection.utility.spec.ts` — bare domains, and every false-positive class (files, properties, versions, emails)                                                                        |
| Unit      | `research-plan.utility.spec.ts` — null on unusable replies, user URLs never dropped, bounds                                                                                                                                                       |
| Unit      | `research-plan-provenance.utility.spec.ts`, `research-url-provenance.utility.spec.ts`, `research-gate-provenance.spec.ts`, `chat-execution-crawl-retrieval.manager.spec.ts` — invented addresses are dropped or refused; given links are followed |
| Unit      | `research-enricher-auto.manager.spec.ts`, `harness-council.spec.ts` — AUTO asks a model on labs; words inside text never overrule the council                                                                                                     |
| Unit      | `research-gate.service.spec.ts` — the walk moves on after a bad reply; outage still crawls the user's link                                                                                                                                        |
| Unit      | `research-orchestrator.manager.spec.ts` — crawl → back to AI → search only when asked; failures narrated                                                                                                                                          |
| Unit      | `research-orchestrator-rounds.manager.spec.ts` — rounds stop on done / no new query / nothing new / cap / budget / Stop; Stop carried to the answer; query budget per depth                                                                       |
| Unit      | `model-research-request.utility.spec.ts`, `surface-promised-search.manager.spec.ts`, `search-continuation-turn.spec.ts`, `orchestration-parity.spec.ts` — request vetting, injection, exfiltration, bounds, local-only, every lab wired           |
| Unit      | thread-generation `generation-pipeline.research-requests.spec.ts` — author and reviewer requests, bounds, injected pages, no link or secret in any query                                                                                          |
| Unit      | `research-gap-check.utility.spec.ts` + `research-request.utility.spec.ts` — gap-check replies (fenced, truncated, junk); request fields sent only when set                                                                                        |
| Unit      | research-service `platform-adapters.spec.ts` + `research-platform.service.spec.ts` + `keyword-query.utility.spec.ts` — allow-listed hosts only, parsers, admin rules                                                                              |
| Unit      | `stream-cancellation.service.spec.ts` — a carried Stop starts the next run aborted, once; a replaced run is never carried                                                                                                                         |
| Unit      | research-service `research-engine.spec.ts` + `search-engine-cache.spec.ts` — depth budgets, expansion only on expansion providers, fusion, cache hit = no unit, thread memory                                                                     |
| Live      | `scripts/qa-lab/research-eval/` — 336-case, 26-language decision and citation evaluation (README there)                                                                                                                                           |
| Unit      | `context-assembly-evidence-fit.spec.ts` — a 150-page crawl fits a 16k model, dropped pages are announced, history budget stays above 0                                                                                                            |
| Unit      | `site-crawl.manager.spec.ts` — link hops fill a large budget on a site with no sitemap; ceiling 200                                                                                                                                               |
| Unit      | `auto-research-resolution.spec.ts` — plan gate before everything, including a URL                                                                                                                                                                 |
| Unit      | `research-progress-bridge.service.spec.ts` — one dedupe key per tick across replicas                                                                                                                                                              |
| Unit      | `research-client.utility.spec.ts` — internal route, service token, no user bearer                                                                                                                                                                 |
| Unit      | `research-fetch-provenance.utility.spec.ts` + `evidence-builder.spec.ts` (`fetchProvenanceOf`) — provenance is kind/outcome only, capped, absent on cache hits                                                                                    |
| Unit      | `escalation-policy.utility.spec.ts` — refusals stop, captcha/429/404 go archive-only, FlareSolverr only after a JS challenge                                                                                                                      |
| Unit      | `fetch-strategy-orchestrator.service.spec.ts` — attempt ceiling, wall clock, thin fallback, `fetch.served` line has no query string                                                                                                               |
| Unit      | `fetch.service.escalation.spec.ts` + `robots-policy.service.spec.ts` — robots Disallow refuses before any strategy; RFC 9309 wildcards                                                                                                            |
| Unit      | `fetch.service.user-link.spec.ts`, `host-read-limiter.service.spec.ts`, `site-crawl.manager.spec.ts` — only a typed link passes robots; crawled pages do not; one site is rate limited                                                            |
| Live      | [skills/verify-the-research-loop-live.md](../skills/verify-the-research-loop-live.md) · [skills/add-a-fetch-strategy.md](../skills/add-a-fetch-strategy.md) (live tier proof)                                                                     |

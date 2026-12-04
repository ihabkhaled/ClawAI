# ADR-243: Research checks its evidence in code, reads published captions, and follows links inside the same budget

Status: Accepted (2026-12-01) · Research engine B5 + B6 · Builds on [ADR-224](adr-224-evidence-store-multi-query-and-research-rounds.md)
(evidence store, multi-query, rounds), [ADR-225](adr-225-research-platform-registry.md) (platform registry) and
[ADR-239](adr-239-code-decides-which-addresses-research-may-open.md) (which addresses research may open).

Amended (2026-12-04): point 9 no longer limits links read by **chat**, which now reads platform captions, YouTube
included, through live-service ([ADR-271](adr-271-chat-reads-and-watches-public-platform-links.md)).

## Context

The research pipeline handed sources to the answering model without checking them. The same story copied to three sites
looked like three confirmations; two sources reporting different figures looked like two facts; nobody checked that a
quoted passage was really on a source. The plan ([batches B5 and B6](../implementation/autonomous-research-engine-plan.md))
asks for source scoring, syndication clustering, contradiction queries, evidence statuses on claims, a claim graph and
timelines, citation verification, captions with timestamps, and a cross-site crawl frontier.

## Decision

1. **Validation is deterministic code in research-service, not a model call** (`src/modules/validation/`). It runs on the
   final bundle of every search-family run (not on `SITE_CRAWL`), in engine and old-shape runs alike. Cost: no model, no
   network, no spend; measured 6 ms median and 49 ms p95 on 150 stored local runs. An error leaves the bundle
   unvalidated (traced `validate warning`), never fails the run.
2. **Copies:** sources are grouped when their content hash matches or when at least 60 % of the shorter text's 5-word
   shingles appear in the longer one (≥ 25 shingles). **Containment was chosen over the plan's simhash**: a syndicated
   story wrapped in another site's menus keeps its words but moves a simhash far. A group counts as one independent
   source; copies are marked `syndicationOf` and listed after the sources they repeat (nothing is removed).
3. **Source score with reasons.** Publisher class (platform registry category first, then known hosts, then government and
   university suffixes) plus page-level reasons: read, snippet only, unreadable, dated, copy, prompt-injection wording.
   Never a bare number: `reasons[]` always travels with the score. Items carry `credibility {sourceClass, level}`.
4. **Claims** are sentences with a comparable figure (a number with a known unit or currency, or a year) that share the
   question's topic words. Each independent group adds at most one SUPPORTS or CONTRADICTS edge with a verbatim quote
   (`readableText`: markdown link syntax removed), checked present in the delivered text. Statuses:
   `VERIFIED`, `STRONGLY_SUPPORTED`, `PARTIALLY_SUPPORTED`, `DISPUTED`, `CONTRADICTED`, `UNVERIFIED`,
   `INSUFFICIENT_EVIDENCE`, each with a plain explanation. **A status is about the figure the sources report, not about
   whether the statement is true.** Precision rules, each added after a wrong verdict on live data:
   - a disagreement needs exactly one figure per shared unit on each side, within 3× of each other (109 m against 5 m,
     or a 0.86 m increase against an 8,848 m height, are different measures);
   - a bound ("less than 10 hours") never disagrees with anything;
   - different months or years never disagree;
   - a figure any on-topic sentence denies or calls a myth is capped at `UNVERIFIED` with an explanation saying so
     (the "10 % of the brain" myth was first reported `VERIFIED`);
   - questions are not claims; one point is listed once.
5. **How it reaches the answer without a consumer change:** `bundle.warnings` gains at most one "these sites carry the same
   text" line and two "sources appear to report different figures" lines. chat-service already prints bundle warnings with
   the evidence, so every chat surface sees them. The lines hold fixed text, host names of a checked shape, numbers and
   unit codes only, **never page text**, because warnings are printed outside the `web_source` fence. Everything else
   (`bundle.validation`, `items[].credibility`, `items[].syndicationOf`, new `stats` counters) is additive;
   thread-generation passes the whole bundle to its authors, so they see it too.
6. **Citation verification** is a service-token route, `POST /internal/research/citations/verify`
   `{userId, runId, citations: [{url, quote?}]}` (≤ 50, quote ≤ 600 characters), owner-scoped (another user's run is 404):
   `VERIFIED`, `URL_ONLY`, `QUOTE_NOT_FOUND`, `URL_NOT_IN_EVIDENCE`. It reads stored evidence only; it never fetches.
7. **Counter-evidence query:** from depth 2 a free expansion slot, and from depth 3 the last slot, becomes
   "`<topic words>` fact check" in the question's language. It is inside the depth budget, so it never adds spend.
8. **Claim graph storage:** `research_claims` and `research_claim_evidence` (additive migration
   `20261130130000_research_claims`), source columns `sourceClass`, `credibilityScore`, `syndicationCluster`. Claims are
   swept with sources after 30 days. A timeline (publish dates and years named in claims) is in the bundle.
9. **Captions (B6):** engine runs from depth 2 read at most two caption files that a read page itself publishes
   (`<track kind="captions|subtitles">`, VTT or SRT), through `FetchService` (robots.txt, SSRF, domain policy, one
   `WEB_FETCH` unit each, 10 s phase cap). YouTube, Google video hosts and `/api/timedtext` are never asked for at all.
   Timed lines (`[m:ss] …`) join the page text; a claim quoted from them carries `timestampSec`.
10. **Cross-site frontier (B6):** engine runs from depth 3 read a quarter of the depth's page budget **second**: unread
    search hits and links on read pages to other sites compete by topic words in the address plus publisher class. Social,
    video, shop and forum links, files, credentials in URLs, token or session parameters, and action paths (log out,
    unsubscribe, delete, …) are refused; one page per site; a copy of a page already read is dropped. Same page budget, so
    no extra cost and the governance page estimate still holds. A link counts as proof under ADR-239 ("a read page
    returned it"), and every fetch still passes `FetchService`.

11. **One page-phase bound.** chat-service waits for the search phase plus a 30 s page phase and drops a run that takes
    longer. The frontier and captions therefore run inside that 30 s: with a frontier the first wave gets 22 s, and the
    later steps get only what is left (skipped under 2 s). Costs: a slow page that finished between 22 s and 30 s is
    now cut at depth 3 and above, and the second wave adds latency (4 to 11 s in live runs when the first was fast).
    Captions are up to two WEB_FETCH units on top of the depth's page budget.

    Since the review of 2026-12-01 the page phase is also bounded by one work deadline for the whole run: 52 s from
    its start, 6 s of it kept for extraction when the run extracts. Extraction had no bound at all: with slow usage
    holds a depth 5 run answered after 102 s and chat had already dropped it. Admission, a picked search provider and
    the usage settlement are bounded too, and a spec holds the sum under chat's 60 s.

12. **A followed link never writes into the warnings (review, 2026-12-01).** chat prints `bundle.warnings` outside the
    untrusted fence, and a followed link is written by a page: an `href` with line breaks reached that list through
    "Fetch failed for ...". A followed link now uses its parsed spelling, and its failure is written to the run's trace
    only. A transcript whose caption address redirected to a refused host is dropped (the redirect itself is still
    followed by the fetch chain, like any page redirect).

## Rejected

- **A model call for claim assessment.** research-service has no model seam today; it would need a new assistant-model
  role in routing, metering and latency per run. It is the natural next step for claims without figures.
- **Speech-to-text for media research found by itself** (the plan's "speech-to-text fallback"): not built. Plan §6 says
  captions and speech-to-text run on research-found media only from what a crawler may read, and STT needs downloading
  the media (bytes, rights, cost, and a transcription seam that takes a URL). Owner decision needed before building it.
- **Removing copies from the bundle:** the user may want the copy's link; counting it once is enough.

## Consequences and limits

- Captions are read only on a live page read: the 15-minute page cache keeps no raw HTML, so a cached page has no
  `<track>` to read (seen live: a second run of the same page read no captions).
- Claims without figures are not assessed; sources in different languages are not compared with each other. Amended
  by [ADR-252](adr-252-claims-without-figures-are-compared-by-a-bounded-model.md): both happen when an admin chooses a
  comparison model; without one this stays true.
- Bounded text matching can still be wrong. The notes say "appear to report" and tell the model to check that both
  measure the same thing.
- Consumers (2026-12-01, [ADR-244](adr-244-model-requested-research-is-bounded-and-vetted-by-code.md) track): chat
  prints the claim statuses to the model inside a `research_validation` untrusted fence; thread generation checks the
  quotes of the chosen draft through the verify route. Both work unchanged with an older research-service. Still open:
  showing statuses in the UI.

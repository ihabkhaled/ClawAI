# ADR-244: Models may ask for more research; code decides whether, how often and with what

Status: Accepted (2026-12-01) · Plan: [autonomous research engine](../implementation/autonomous-research-engine-plan.md),
batch B7 and the open item "Compare, Consensus, Escalation and the labs do not continue a promised search yet".
Extends [ADR-227](adr-227-a-promised-search-is-finished-not-stored.md),
[ADR-193](adr-193-a-failed-thread-review-names-its-real-cause-and-fills-evidence-gaps-once.md) and
[ADR-239](adr-239-code-decides-which-addresses-research-may-open.md).

## Context

- Normal chat, Compare and Consensus finished a promised search (ADR-227). Escalation and the seven labs stored the
  promise as their answer.
- An answering model that had web sources could not ask for one more search.
- In Threads only a keyword-matched sourcing blocker could reopen research, once. Authors and reviewers could not ask.
- Web pages, files and tool results are read by these models and can tell them what to ask for.
- Found while building this: research-service opens every link in the `intent` it receives
  (`research.manager.ts`, `detectUrlsInText(dto.intent)`). Thread generation sent model-written queries (planner
  queries, reviewer blockers) as the intent, so a link a model wrote would have been fetched. That is a fetch chosen by
  a model (rule 50 §12) and a way for conversation text to leave in a URL.

## Decision

### Chat surfaces (chat-service)

1. **One pipeline.** `SurfacePromisedSearchManager` (offer, then finish) serves Compare, Consensus, Escalation and
   the labs. The labs reach it through `ModeExecutionGatewayManager.run`: a call whose answer the user reads sets
   `finishSearch`; planners, classifiers and graders (decompose planner, verifier check, cost classifier, Compare
   judge, judge and critic) never do. Normal chat keeps ADR-227's two-message flow and applies the same vetting.
2. **The request.** On a turn that has web sources and may use the web, the answering call gets one note: if, and only
   if, the sources do not answer, reply with only `<request_research>query</request_research>`. It is text, not a
   native tool: it works for every model and keeps streaming. A `request_research` tool call a model makes anyway is
   recognised too.
3. **Bounds.** One round per answer. One workspace per run shared by all lanes, tiers and stages: at most 4 distinct
   searches, 12 extra model calls, and no new search more than 180 s after the first. Every extra call goes through the
   chokepoint (token quota, PAYG hold, lab ceilings); normal chat also checks token-quota room first and makes no
   extra call without it. Research units are held by research-service.
4. **Where the web is forbidden.** No offer and no model-requested or promised search when research is off, the plan
   has none, or the turn is local-only (a `LOCAL_ONLY` or `PRIVACY_FIRST` message or thread).
5. **Injection.** A source on the turn (web fence, evidence, file, workspace snippet, tool result) that names the
   ability or carries tool-call markup switches it off for that answer. A query of six or more words copied from a
   source, and not typed by the user, is refused. From every model-written query, links, bare domains, `site:` and
   `inurl:` filters, email addresses and long secret-like tokens the user never typed are removed, and it is cut to
   200 characters. A refused request gets one follow-up that says no more search will run.

### Thread generation

6. **Who may ask.** Author, Judge and Critic replies may carry the optional `researchRequests` (3 per reply).
   Authors get one pass per attempt and then write again on the enlarged bundle. A failed review reopens research for
   its sourcing blockers (ADR-193) and its requests, at most twice per attempt.
7. **One workspace per job.** The job's evidence bundle is the shared workspace (merged, saved, existing ids kept).
   Bounds per attempt: 3 model-written queries per pass and 6 in total, no repeat of a searched query, no new pass 12
   minutes after the attempt began, the spend ceiling and healing budget as before, and a failed or empty pass ends
   further passes.
8. **Injection and exfiltration.** A bundle item that names the request key disables requests for the job; a query
   copied from an item is refused. **Every** query sent to research-service (planner, blockers, requests) loses links,
   domains, site filters, emails and secret-like tokens the owner did not type.

9. **Room for later passes.** The first pass leaves 12 item slots and 20,000 characters of the bundle free. Found
   while testing this: six queries filled all 45 slots, so every later pass (ADR-193's too) merged nothing and ended
   `EVIDENCE_GAP_RESEARCH_EMPTY`.

### Amendment (independent review, 2026-12-01)

Decisions 5, 7 and 8 were bypassable as first built. Fixed, each with a failing test first:

- A fence ends only at **its own** closing tag. A page line such as `</p>` used to end the checked text, so the rest
  of the page escaped the injection switch and the copied-query refusal on Compare, Consensus, Escalation and the labs.
- Memories, context packs and other-chat excerpts count as sources: a long run copied from one does not leave.
- Only what the user **typed** proves a link or a secret. Quoted text does not. A quoted passage may still be searched
  word for word ("check this quote").
- When the asking call ran plugin or web tools, no query the model wrote is searched: those results never reach the
  checks. The user's own words may still be searched.
- A secret wrapped in quotes, brackets, punctuation or `key:` is removed (both services). The length cut falls between
  words, and the copied-query check runs again on the cleaned query.
- A Stop pressed during the follow-up search makes no second model call. The continuation of a cut chat answer is not
  offered the ability.
- Threads: invisible characters no longer hide the request key or a copied query; nested evidence text, claims,
  assistant turns and attached files of the shared chat count as sources.
- Threads: a failed second writing keeps the first drafts. A requested pass no longer fails a job that had valid drafts.

## The ADR-243 consumers (same track)

- **Chat** prints `bundle.validation` claims after the sources in a `research_validation trust="untrusted"` fence (8
  claims, no angle bracket survives inside), counts it in the prompt overhead, keeps both rounds' claims when runs are
  merged, and includes the text in the injection scan above.
- **Thread generation** reads quoted passages (25 to 600 characters on a line with citation markers, 20 per draft) of
  the draft the Judge chose and asks `citations/verify` once per research run, for the job owner. A quote no cited
  source holds sends the round back before the Critic (`CITATION_QUOTE_NOT_FOUND`); on the last round the draft goes
  on with `CITATION_QUOTE_UNVERIFIED` for the owner, so a translated quote never costs the job. A resumed checkpoint
  (no run ids), an older service or an outage changes nothing. The author's own edit review does not check quotes.

## Consequences

- A researched turn's prompt is about 90 tokens longer. A request costs one extra answer call and at most one search.
- A page that merely documents tool-call syntax switches follow-up research off for that answer (fail safe).
- The author and review prompts changed, so jobs in flight pay their role calls again once.
- Not covered: Runtime V2 agent runs (own nudge), Consensus synthesis (TD-044), graders. The user's own send-time
  research on a local-only turn is unchanged (queries go to search providers, as documented before); the owner decided on
  2026-12-01 that local-only means local models only, so web research the user switched on is not blocked.
- research-service still opens links found in any internal `intent`. Callers must clean model text; a service-side
  flag for "open no links" would remove the need to trust each caller.
- Limits that remain, because vetting is a filter and not a proof: a source can still talk a model into putting short
  or reworded private text into a query (the query reaches search providers, with no link, domain or secret). Earlier
  assistant answers in chat are not scanned. A successful second writing in Threads spends the job's cap, so a tight cap
  can leave too little for the review. A lab or Compare follow-up that fails fails that lane. A continuation of a cut
  follow-up answer on those surfaces does not carry the new sources.

## Amendment (live adversarial run on the local stack, 2026-12-01)

Free Ollama Cloud models, real routes, SerpAPI off. Injected attachments, injected evidence (planted in the local
database, then regenerated), markup replies, Compare, a lab, a crawl turn, Stop and one Thread job. Five defects,
each with a failing test first:

1. **The crawl tool loop ran unvetted web calls.** Chat offers that loop only `get_crawled_page`, but any
   `web_search` a model made was run with its query as written, with no plan check and no limit (up to 50 turns, any
   number of calls each). A unit test sent a saved memory's text to search that way. Now `admitToolLoopWebCall`:
   web allowed (plan, not local-only), the same vetting (the loop's own tool results count as sources), at most 4
   searches and 8 fetches for one answer.
2. **One added word beat the copy check.** A query was refused only when the whole of it sat inside one source. Now
   no run of six words from the user's private text (files, memories, packs, workspace items, other chats) may be in
   a query unless the user typed it. Web pages keep the whole-query rule, so a title can be searched. Threads had
   the same hole for attached files.
3. **Threads checked only the raw request.** A copied line with a link attached passed, and the link was then
   removed. The check now also runs on the query that is sent.
4. **The planner's fallback query was not vetted.** When a model promised a search and named no query, a planner
   wrote one from the conversation and saved memories and it was searched as it was. It is now vetted.
5. **Stop during the promise check did nothing.** The first stream had ended and nothing held the thread's Stop
   key, so a search and a second paid call followed. Normal chat now holds the key from the check until the second
   call. Proven live (`cancelled:true`, no search, no second call).

Also: normal chat's follow-up search now uses the search provider the user chose (it used every enabled provider,
paid ones included), stored as `researchProviderId` on the user message.

Speed (CI, same day): vetting one query against a megabyte of private text took about 250 ms, because every source was
folded (normalised, stripped, lower-cased) about five times per query and again for every later query of the answer. It
now costs 29 ms the first time and 5 ms after (same machine, same input; CI's coverage run had measured 2.1 s). Two
changes, no protection removed: `stripHostileCodePoints` is one native pass (it was a per-character loop, 54 ms per
megabyte, and the fence code calls it on every source), and `LongTextCache` remembers the fold and the word index of each
long text (16 texts, 4,000,000 result characters at most, oldest forgotten first), shared by the ability check, the
copy check and the private-run check. The timing test now counts folds (exact on any machine) and keeps only a generous clock bound.

Seen live and not changed:

- A Thread job whose **owner's topic** asked the authors to search a sentence of an attached file searched five of its
  words (`verify orchid quartz lantern delta harbor today`). The rest was cut by nothing: five words is under the
  six-word bound above. Lowering the bound also refuses ordinary fact checks of a file; owner decision.
  Re-read 2026-12-03 (wave 7, D3): the code (`MODEL_RESEARCH_DICTATED_MIN_WORDS = 6`, `>=` six, in chat-service and
  thread-generation-service), this ADR, rule 50 and both service guides all say "no run of six words", so five is allowed
  by the written rule, not a defect. Nothing was changed; `research-workspace.exfiltration.spec.ts` now pins five allowed and
  six refused, so a change of the bound becomes a visible, deliberate edit. The owner still decides whether it should be five.
- A model can still repeat a private line and an injected link **in its answer** (gpt-oss did, for an injected
  attachment). Images from other hosts are blocked by the web app's CSP, so nothing loads without a click.

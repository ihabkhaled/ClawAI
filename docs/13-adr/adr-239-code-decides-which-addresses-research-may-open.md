# ADR-239: Code decides which addresses research may open, and a model decides whether to research

- Status: Accepted (2026-11-30). Built and measured on the local stack; not deployed.
- Owner report: the research planner invents links, and chitchat, translation and rewriting still search the web.
- QA: [research-links](../qa-evidence/2026-11-30-research-links.md).
- Amends [ADR-098](adr-098-auto-research-is-an-ai-driven-narrated-loop.md),
  [ADR-136](adr-136-hidden-platform-self-awareness.md) and [ADR-223](adr-223-harness-council-decides-research.md).

## Context

`parseResearchPlan` kept every well-formed URL a planner wrote. On the local stack the planner opened
`https://www.prisma.io/docs` for "read the Prisma docs site", and "open that link" crawled a page that only an earlier
AI answer had made up. The `web_fetch` tool read any `http(s)` address a model composed.

Over-research had three causes, none of them the models: a phrase match for "search ... web" and "google it" overruled
a unanimous council "no" (so "paraphrase: we search the web ..." searched); Compare and the labs decided AUTO from
word lists; and the "is this about ClawAI?" phrases read the platform's site with no model asked.

## Decision

1. **An address is fetched only with proof from outside the model** (`isProvenAddress`): the user typed it (this
   message or an earlier one), a search or a read page returned it (stored research items, links in their text, stored
   citations, web tool results), or it is on the platform's own `PUBLIC_SITE_URL`. A domain the user typed that the
   link detector does not know proves its front page only. Scheme, `www.`, a trailing slash and the fragment do not
   change an address; the path and query do. An assistant's own text, saved memories and attachments prove nothing to
   the planner.
2. **Planner.** An unproven address is dropped. A plan left with nothing to crawl searches, and the planner's sentence
   about reading the page is not shown.
3. **`web_fetch` tool.** Same rule over what the model was given: user turns, the system prompt (evidence, files,
   memory, platform), successful fenced web results, pages crawled for the turn and stored research. A link seen in a
   result is followed. Anything else is refused before it is metered or sent, and the refusal tells the model to
   `web_search`. This also stops a prompt-injected page from making the model send data out inside an address.
4. **The model judges whether to research** (rule 67). No phrase match overrules a model that answered. The prompts say
   that an order to search needs research and that words inside text to translate or rewrite are not an order. Word
   lists decide only when no model answers.
5. **Compare and the labs ask the same gate** as normal chat for AUTO.
6. **Reading the platform's own site needs a model's yes** (`confirmsPlatformQuestion`); the phrase match only finds
   the candidate, and stands when no model answers.

## Paths and what applies to each

| Path                                      | Model output that could reach a fetch     | Rule                                                                            |
| ----------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------- |
| AUTO planner (`plan.urls`)                | URLs, appended to the crawl intent        | Proof required                                                                  |
| Council, gap check, post-crawl re-plan    | queries only                              | None needed: research-service opens URLs from `intent`                          |
| Explicit mode follow-up, promised search  | a query only (a URL in it is search text) | None needed, same reason                                                        |
| `web_fetch` tool loop                     | the URL                                   | Proof required                                                                  |
| `web_search` tool, `get_crawled_page`     | a query, or a page already in memory      | None needed                                                                     |
| Compare and lab research                  | none: the user's text or `researchQuery`  | Fetches search results only                                                     |
| research-service routes for other clients | the caller's URL                          | Out of reach: it cannot know who wrote it. SSRF, robots and the plan gate apply |

## Consequences

- "Read the Prisma docs site" now searches and reads results instead of opening a guessed address. When the guess was
  right this costs one search.
- A model can no longer derive an address (a raw-file URL from a repository URL, page 2 by editing a query). It must
  find it by search or in a page's links.
- A site named only in a saved memory or an attachment is searched, not crawled.
- AUTO on Compare and the labs now spends one helper-model decision and waits for it.
- Research quality on small talk and translation depends on the admin's council and gate models. A real order to
  search now relies on those models too; it was measured, not guaranteed.

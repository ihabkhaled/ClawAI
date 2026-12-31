# ADR-354: Deep research reuse keeps public addresses only

- Status: Proposed
- Date: 2026-12-31
- Asked by: the owner (deep research brief, reuse of public research)

## Context

Two users may ask the same public question. The second job pays vendor searches to find pages the first one already
opened. Anything kept for that must never show one user another user's question, files, text or identity.

## Decision

1. A separate table, `research_public_artifacts`, with no owner, job, report, topic or text column: a hash of the match
   fields and, per source, the address, source type, publication date, language and country.
2. Only an eligible job writes or reads: started on the research page, no thread, own questions or focus, and a topic with
   no e-mail, long number, link or secret shape. Chat-started jobs are out, so chat text and files never take part.
3. Only a page the job opened itself (`LIVE` or `ARCHIVE`) is kept: no vendor read, snippet, social post, page that
   addresses a model, or address with credentials, an access parameter, a long opaque run, a port or a local host.
4. A match needs every field equal: topic (normalised), languages, countries, report language, size, query and page
   limits, and a policy version. Similar words are a miss.
5. The later job gets links, not evidence. It opens each page through the normal safe fetch path, and a link it never
   opened is never cited. A reused link is not stored again, so age cannot be extended.
6. `research.deepReuse.enabled` is off; `research.deepReuse.maxAgeHours` is 24.

## Not decided or not built

- Searches are not skipped and no price changes: a match adds pages, it does not yet save vendor calls.
- The report does not say that some links came from earlier public research. Add that before turning the switch on.
- Consent records (plan wave W3) do not exist. When they do, a job with flagged input must be ineligible by that record.
- One job doing the vendor work for two equal jobs at once (single flight).

## Consequences

- The topic check is a pattern check. A private topic written in plain words passes it; what the other user then gets is
  public addresses for the exact same words, never the words, the report or who asked.
- Deleting a job or an account leaves the artifact: it holds nothing that points to a person, and it expires.

# ADR-356: A report is edited as new versions and translated on the platform's money

- Status: Proposed
- Date: 2026-12-31
- Asked by: the owner (Deep research: better report, edit, translate, export)

## Context

A finished report was one text on the job, readable and exportable only as written.

## Decision

1. **The written report is never overwritten.** `research_jobs.reportMarkdown` decides the price and stays version 0.
   An owner's edit is a row in `research_report_revisions`; `reportRevision` is the current one and the conditional
   update on it makes one of two concurrent edits win (the other gets 409).
2. **Translation is free to the reader and off.** `research.deepReport.translationEnabled` is false by default. The
   model is the admin's `RESEARCH_NOTES` role with its own published price; no priced model, no call.
3. **Money is held before the call.** The worst case of every part is held in `research_translation_spend` under one
   advisory lock, against a per-day platform limit and a per-user daily count. A sent call with no answer is booked at
   its worst. A lost booking leaves the hold counted. The spend rows hold no text and outlive a removed report.
4. **A translation is kept only if it kept the facts:** the links and citation numbers are exactly the source's and
   every figure of two digits or more is still there. So injected web text cannot plant a link through the model.
5. Saved per job, version and language. Export sends the text on screen (version or translation).
6. Removing a report (owner, retention, account) removes its versions and translations.

## Update 2026-12-31: readers of a shared link (owner decision)

1. **Signed-in only.** `POST research/deep/shared/translations` (and `/status`) are not public routes. The token is in
   the body and the link is checked on every call, so stop, expiry, takedown and the share switch hold at once.
2. **One translation for everyone.** Owner and readers use the same row per job, version and language, so it is paid
   once. It is made from the text the public view shows (credentials in addresses and secrets removed), and a shared
   answer is cleaned again on the way out.
3. **The asker pays nothing, but their own day is counted:** `research.deepReport.translationsPerUserPerDay`
   (default 10) covers their own and shared reports together. The platform's daily cap still applies. Both routes also
   count against the share link's per-address and per-link read limits.
4. **Redis in front, the database behind** (`research.deepReport.translationCacheSeconds`, default one hour). A finished
   text never changes; access is checked before the cache is read.
5. A running translation marks itself alive before each part, so a long one is not taken for abandoned and paid twice.

## Consequences

- A report that writes a figure as a word, or a model that does, fails the check and the original is shown; the money
  of that attempt is still spent.
- The chat message keeps the written report: an edit changes the research page only.
- Not built: streaming of a first translation, translating source titles outside the report text, a per-link
  switch that turns translation off for one share.

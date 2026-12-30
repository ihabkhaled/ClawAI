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

## Consequences

- A report that writes a figure as a word, or a model that does, fails the check and the original is shown; the money
  of that attempt is still spent.
- The chat message keeps the written report: an edit changes the research page only.
- Not built: streaming of a first translation, translation of a shared link (no sharing yet), translating source
  titles outside the report text.

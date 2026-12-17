# ADR-281: A deep research job asks the academic APIs, writes a cited report and tells its owner

- Status: Accepted (2026-12-11). Built and unit-tested; a successful job (academic round, report, ready notice) ran on the local
  stack the same day. The failed notice has not run live. Not deployed.
- Extends: [ADR-253](adr-253-very-large-research-is-a-bounded-background-job.md). Reuses the model rules of
  [ADR-252](adr-252-claims-without-figures-are-compared-by-a-bounded-model.md) and the notifications of
  [ADR-164](adr-164-user-notifications-live-in-auth-service-and-are-requested-by-event.md).
- Code: `apps/claw-research-service/src/modules/deep-research/`, frontend `/deep-research`.

## Context

A background job ended with a list of sources only. It never asked the academic APIs the platform registry already
has, and its owner had to keep the page open to learn that it ended.

## Decision

1. **One academic round per job.** The enabled `ACADEMIC` platforms with an official API (at most 5) are asked once,
   with the head of the owner's topic only. The round counts as one query of the job's cap, each request is metered
   like any platform call (`platformCalls`), and the start estimate includes up to 6 of them. Disabling a platform
   row is the switch.
2. **A report after the result is saved.** Only a `COMPLETED` job with at least 2 usable sources. One call to the
   model of the `RESEARCH_VALIDATION` assistant role: no new role, no env var. An empty role or a claim-check daily
   cap of 0 means no report.
3. **Money first.** The worst case (never above $0.10) is held on the job's ledger row before the call, under the
   same daily cap as claim checks and the plan's money budget; the real cost is booked after and added to the job.
4. **Hostile text.** Titles and excerpts go only between nonce markers; a source that addresses a model is not sent.
5. **Code owns the citations.** A citation of a source that was not sent is dropped, a paragraph left with none is
   dropped, and addresses and bracketed numbers are removed from the model's text. The report is stored as sections
   (`research_jobs.report`) and shown as plain text.
6. **A failure changes nothing else.** The job and its sources stay; the page says the report could not be written.
7. **The owner is told.** `user.notification_requested` with `DEEP_RESEARCH_READY` or `DEEP_RESEARCH_FAILED`
   (once per job, fixed copy, no topic and no web text). Nothing is sent for the owner's own cancel.

## Consequences

- Reports share the claim-check daily cap, so a busy day of reports leaves less for claim checks, and the reverse.
- The report is written in the background and is not resumed: a restart in that moment loses it, and the page shows
  it as unavailable after 5 minutes.
- Auth-service must be deployed before research-service, or it refuses the two new notification kinds.
- Migration `20261211090000_deep_research_report` adds two columns.

## Addendum (2026-12-17)

The one-call report (items 3 to 6) was removed by [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md): research-service now plans, writes notes and hands over evidence; chat-service writes the report. The academic round and the owner notice stay.

# An image leaves alone the Deep research jobs it cannot price

Date: 2026-12-30. Services: auth-service, research-service, chat-service. Shared types.

## Before

The database can say which price rule a job follows (`pricePolicyVersion`), but no code looked at it. During a rollout or
after a rollback, an image without a rule would have run, written, settled or refunded such a job under the old rule.

## After

- **auth-service** writes the rule and the `WALLET` billing value at the first insert, before money moves. It keeps money only
  when both it and the caller run the row's rule; otherwise it answers 409 before anything changes. Giving everything back is
  always allowed. Once a switch time is stored, a start under the old rules is refused.
- **research-service** takes, settles, sweeps and ends only jobs of the rules it lists. Any other job stays as it is and never
  blocks the next one. The owner's cancel and delete are written down for the newer image. A report for such a job is
  answered with a 503, so the writer keeps it.
- **A new event name**, `research.deep_job.priced_sources_ready`, carries the hand-over of a job above rule 1. An older
  chat-service has no queue for it.
- **chat-service** refuses to call a model for such a job, because no funding grant exists yet.
- A gauge counts the waiting jobs, and an alert fires after 15 minutes.

**No behaviour changes for any job that exists today.** Every image of this release runs rule 1 only and nothing starts a
job of a higher rule.

## Why

- A row nobody can price is better left owed than settled wrongly: a newer image finishes it, and nobody loses money.
- The version is checked in the query, not after the read, so an unknown job cannot fill a batch or sit first in the queue.
- A new event name was chosen over a field in the old event: an older image ignores a field it does not know and would write.

## Rollback

Going back to an image from this release on needs nothing. An older one does not look at the number; the deploy floor
([record](2026-12-30-deep-research-deploy-floor.md)) refuses it: [runbook](../11-runbooks/runbook-deep-research-storage-rollback.md).

## Left open

- Prices, frozen terms, top-ups and funding grants of the higher rule are not built. Nothing writes the switch time.
- The image that adds the rule must also carry out the cancels and deletes written on its jobs, and refund top-ups itself:
  a give-back by this image returns the first charge only.
- A start that read "not switched yet" just before the time is stored can still finish under the old rules.
- Seen, not changed: deleting a finished job of today's rules before it is settled wipes its report, and it is then given back
  instead of charged. Fixed the same day: [the money of a job outlives its report](2026-12-30-deep-research-money-outlives-reports.md).

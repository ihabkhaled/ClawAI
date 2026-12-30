# ADR-341: Deep research jobs run first come, first served, and never pay for each other's wait

- Status: Proposed
- Date: 2026-12-30
- Asked by: the owner (deep research brief, parallel jobs and queueing)

## Context

Several jobs share one worker: one search lane per process (`searchIntervalMs`), one page-reading gate
(`research.deepWorker.fetchesTotal`) and a few job slots. Under load two things crossed job boundaries: a page still
waiting for a reading slot when its job's page phase ended was stored as a failed read and never tried again, and the
time a job spent waiting behind other jobs' searches counted against its own time limit. Paid plans also ran before
Free ones and had queue places kept for them.

## Decision

1. The queue is first come, first served by the moment a job was accepted (`createdAt`, then id). A plan buys no place:
   `queuePlacesReservedForPaid` and `freeJobPriorityAfterMinutes` are removed. A job that is backing off is skipped and
   keeps its age.
2. A page that never got its turn goes back to the unread pages and gives its place in the page cap back. Only a page
   whose fetch started can fail.
   No fetch, first try or retry, starts after the phase ended; one already running may finish within one more
   phase length.
3. The search pacer says how long a search waited behind other jobs; that time is not counted in the job's `activeMs`.

## Consequences

- A paid user can now wait behind a Free one. Queue length, per-user and daily start caps still bound one person.
- A busy worker makes jobs take longer on the clock instead of making their reports thinner.
- A job's wall-clock time may exceed its time limit by its waiting; `research.deepJob.jobTtlHours` stays the outer bound.

## Alternatives

- Longer `pagesPhaseMs`: hides the loss until the next load level.
- One search lane per job: multiplies the rate sent to the search vendors.

## Amendment (2026-12-30): Free cap on the queue

Free, trial and no-plan accounts together may hold at most `research.deepAdmission.maxQueuedFreeJobs` (7) queued
jobs, always below the queue cap, counted under the admission lock. Administrators are exempt. The order stays first
come, first served. Without it those accounts alone could fill the queue and lock out paying users.
Trial and default plans count as Free for this cap, whatever their name (`open_tier`, stored at admission).

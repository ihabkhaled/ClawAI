# Deep research: the owner can pause and resume their own job

Date: 2026-12-31. Services: research-service, web. Switch off: nobody sees it.

## Before

- Only the money limit paused a job. The brief and the plan (tasks 3.1 and 3.4) also ask for a pause by the owner.
- The state `PAUSED_OWNER`, its label and its reason existed and nothing wrote them.

## Now

- Pause and Resume on the chat card and the job page, plus Finish now while paused.
- It takes effect between two slices; calls already paid for are booked. No amount changes.
- At most `ownerPausesPerJob` pauses of at most `ownerPauseMaxHours` each. A pause nobody resumes ends as Finish now.
- Off until `research.deepJob.ownerPauseEnabled` is turned on; only jobs with an accepted limit, and none is sold yet.

## Why

A person who wants to stop spending for a while should not have to choose between cancelling and letting it run.

## Rollback

One additive migration. See the
[runbook](../11-runbooks/runbook-deep-research-storage-rollback.md) for jobs left paused.

## Left open

No notification before the deadline. A resume can now carry a new focus
([later change](2026-12-31-deep-research-sources-focus-and-notice.md)). A resume does not re-check the plan or a
suspension. No end-to-end or browser proof.

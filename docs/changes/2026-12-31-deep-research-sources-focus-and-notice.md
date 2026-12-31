# Deep research: hidden vendor errors, a new focus on resume, and a notice before a report goes

Date: 2026-12-31. Services: research-service, auth-service, web, shared-types.

## Before

- A search vendor that answered HTTP 200 with an error inside and no rows was read as "nothing found".
- A paused job could only go on with the same focus.
- A report was deleted at its date with no notice.
- Asking for more languages than searches gave no warning.

## Now

- Such an answer is a failure, in searches, platform reads and health checks. **This one is on for everybody.**
- Resume can carry a new focus; the job plans again with what it has left. Behind `research.deepJob.ownerPauseEnabled` (off).
- The owner can be told once, some days before the delete date: `research.deepAdmission.expiryNoticeDays` (0 = off).
- Gap rounds can also ask social sources: `research.deepGaps.socialRounds` (0 = off).
- The start page says when some chosen languages will get no search. On for whoever may use Deep research.

## Why

A failure shown as "nothing found" makes a report claim an absence it never checked. The others are open rows of the
Deep research plan.

## Deploy and rollback

auth-service must know the new notice kind before the notice is switched on. The deploy recreates both services together, not
auth first; that is safe because `expiryNoticeDays` is 0. Turn it on only after auth-service runs this release. One additive, nullable column (`expiryNoticeAt`). Rollback: set the
settings back to 0 or false; the older image ignores the column.

## Left open

No live vendor, browser or email proof. The new texts had no native reader. See the
[QA record](../qa-evidence/2026-12-31-deep-research-sources-focus-and-notice.md).

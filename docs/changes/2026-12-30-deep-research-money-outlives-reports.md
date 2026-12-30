# The money of a Deep research job outlives its report

Date: 2026-12-30. Service: research-service. One settings text on the web.

## Before

- A finished job is charged only when it has a report. Deleting the job wiped the report, so a job its owner deleted before the
  settlement was sent (an outage of auth-service, or a few seconds) was given back instead of charged.
- The admin refund figures use the same test, so a job that was charged and then deleted was counted as a refund.
- After the retention days the whole job row was deleted, and its rows in `research_job_charges` would have gone with it. Nothing writes that
  table yet; the next price rule will.

## After

- Deleting a job, by its owner or by retention, removes every text and source and keeps the row: status, counters, cost, price,
  charges, and the mark that a report existed. The settlement and the refund figures are the same before and after.
- A new column, `removal`, says who emptied it: `OWNER`, `RETENTION` or `ACCOUNT`. The dashboard says "removed by the owner" only for
  the first.
- The database refuses to delete a job that has charges.
- Deleting an account still deletes its jobs and their charges. A row kept only until it is settled is deleted after that.
- A report that arrives after the delete cannot put its text back.

**Behaviour change for a customer:** deleting a finished report before it is settled no longer returns its price. A job with no
report is still given back, and a cancelled job follows the same rule as before.

## Why

- What was used is charged, also when the result is then deleted.
- The row is kept instead of copying its money to another table: the cost, the price, the request key and the charges already
  point at it, and a copy could disagree with it.
- The mark is kept on every deleted job, not only on an unsettled one, because the refund figures read it afterwards.
- `RESTRICT` instead of `CASCADE`: an older image's sweep must fail loudly, not delete money rows.

## Rollback

[Runbook](../11-runbooks/runbook-deep-research-storage-rollback.md). The migration adds one nullable column and one index and changes one
foreign key on an empty table.

## Left open

- Jobs deleted before this release keep an empty report, so the refund figures of the last 30 days still count them as refunds.
- How long the emptied rows are kept is not decided. _Unknown - ask the owner and record the answer._ They hold the user id.
- Per-plan report days, exports, chat copies and the run's bundle at retention belong to the later retention work.
- The table no longer shrinks, so the claim query's known walk over ended jobs grows with it.

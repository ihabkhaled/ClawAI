# Runbook: auth-service or research-service goes back past the new Deep research values

**When:** a release is put back to an image that does not know a value the database now holds: the `WALLET` billing value
of `deep_research_admissions` (auth-service), or the job states `PAUSED_BUDGET`, `EXTENDING`, `PAUSED_OWNER` and
`WAITING_REMOTE` (research-service API and worker).

**The release that adds the values writes none of them.** If that release fails to deploy, the deployer may still print
`THE OLDER IMAGE CANNOT READ the rows` with these two file names. There are no such rows yet: nothing has to be done, and
running the files is harmless. The release just before the first one that writes the values knows them and needs nothing.
The files matter only when you go back further than that.

**What you see then:** the older service answers 500 with `Value 'WALLET' not found in enum 'DeepResearchBillingKind'`,
or a user's job list fails on a state it does not know. The deployer never runs the files.

**What to do,** once the older containers are up (`<newer commit>` is the release you left):

```bash
git show <newer commit>:scripts/rollback/20261230100200_restore_deep_research_wallet_billing.sql \
  | docker exec -i claw-pg-auth psql -U claw -d claw_auth -1 -v ON_ERROR_STOP=1

git show <newer commit>:scripts/rollback/20261230110200_restore_deep_research_pause_statuses.sql \
  | docker exec -i claw-pg-research psql -U claw -d claw_research -1 -v ON_ERROR_STOP=1
```

Run only the file of the service that went back. Use the names in the production `.env` if `PG_AUTH_*` or `PG_RESEARCH_*`
change them. Each is one transaction, is safe to run twice and needs no restart.

## What the auth file does

- A finished `WALLET` admission whose refund is recorded shows as `EXEMPT`: a repeated settlement of it moves no money.
  The real value waits in `rolled_back_deep_research_admissions`.
- An admission still open, or finished but still owed money, **stays `WALLET` on purpose**. The older image answers 500 for
  it, the job stays owed, and it settles correctly after the release goes forward again. Do not edit these rows by hand.

## What the research file does

- A paused job shows as `QUEUED` under a lease nobody can take (`leaseToken = 'rolled-back'`, `leaseUntil` in the year
  9999). The older image does not run, end or settle it, and its money stays where it is.
- While it waits it counts against its owner's and the platform's queue limits. The owner may cancel it; a cancelled job
  stays cancelled.
- The real state and lease wait in `rolled_back_research_jobs`.

## Jobs their owner paused (from 2026-12-31)

The release before the owner pause knows the state `PAUSED_OWNER` but never ends such a job. Only if the switch
`research.deepJob.ownerPauseEnabled` was ever on and you roll back to that release, turn each into a money pause: it then
ends at its own deadline, and its owner can still cancel it.

```sql
UPDATE "research_jobs" SET "status" = 'PAUSED_BUDGET' WHERE "status"::text = 'PAUSED_OWNER';
```

## Going forward again

Deploy the newer release as usual. Each file removed its migration's row from `_prisma_migrations`, so the release runs
it again: the values come back and the `rolled_back_*` table is dropped. Check that it is gone:

```bash
docker exec claw-pg-auth psql -U claw -d claw_auth -c '\dt rolled_back_*'
docker exec claw-pg-research psql -U claw -d claw_research -c '\dt rolled_back_*'
```

## Jobs of a newer price rule

A job or an admission carries the number of its price rule (`pricePolicyVersion`, empty = the existing rules). An image that
has the old-image guards (from the release after the storage release) **leaves a job of a rule it does not know alone**: it does
not claim, settle, hand over, sweep or end it, and the jobs behind it go on. So going back to such an image needs no file.

1. `claw_research_deep_jobs_unknown_price_rule` counts them, and `ClawDeepResearchJobsWaitForNewerImage` fires after 15 minutes.
2. The owner still sees the job. A cancel or a delete is written down and carried out by the newer image.
3. auth-service refuses to keep money for such an admission (409 `DEEP_RESEARCH_PRICE_POLICY_UNKNOWN`). Giving everything back
   always works.
4. **Fix:** deploy the newer release again. Never edit the version by hand: the job would be priced under the wrong rule.

An image from before the guards does not look at the number and would run the job. The deployer refuses such an image, on the
automatic and the manual path ([price floor](../PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again)).
That also means this file's SQL is no longer needed through `deploy-prod.sh` once a labelled release is recorded: the deployer
will not go back that far. It stays for a database restored or served by hand.

## Going back past the release that keeps money after a report is deleted

An image from before it needs no file, but until the newer release is back:

1. A finished job whose owner deletes it before it is settled is given back instead of charged.
2. Its retention sweep deletes emptied rows again. A job that has rows in `research_job_charges` is refused by the database, so
   the whole sweep logs `research.deep sweep failed` every round and removes nothing. No money is lost: go forward, do not
   drop the constraint.

## Everything else in the same change

The new tables, columns and indexes are additive. An older image ignores them: leave them in place. Do not drop an enum
value, a column or a table to "clean up" after a rollback.

## Rehearse it

Only on a throwaway PostgreSQL, never on a shared server:

```bash
REHEARSAL_PG_URL=postgres://postgres:<password>@<throwaway-host>:5432 \
  node scripts/qa/deep-research-storage-migrations/rehearse.mjs
```

It builds both databases from the earlier migrations, inserts made-up rows, applies the new ones, runs the seeder and both
files twice, and goes forward again. `--old-schema-auth=<file>` and `--old-schema-research=<file>` (the two schemas before
the change) also prove that the previous Prisma client reads the rows.

Why the values and the rows are separate migrations: PostgreSQL cannot use an enum value in the transaction that adds it.
The check is `tools/__tests__/rollback-sql.test.mjs`.

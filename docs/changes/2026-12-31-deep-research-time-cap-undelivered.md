# 2026-12-31: a Deep research job cut by its time limit counts what it never searched

Built, not in use: the counts feed price rule 2, which no image runs yet.

## Before

When the time limit ended a job, only the searches it had sent were counted. 10 answered of 100 planned read as 100%
delivered, so no refund applied and the job could be charged its full price.

## After

1. A `TIME_CAP` end counts the searches still queued as not delivered, never past the job's search cap, as an outage
   already did. 10 of 100 is 10%: at or under the success share a delivered report returns everything.
2. Option units already scheduled follow the same rule.
3. The owner's cancel and the job's own money and count limits are unchanged.
4. Price rule 1, which is what runs, does not read these counts.

No migration, setting, route or event. Release research-service before the price switch.

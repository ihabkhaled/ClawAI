# Deep research: planning keeps its lease, and a long report arrives whole

Date: 2026-12-31. Services: research-service, chat-service. No price, charge or refund rule changes.

## Before

- **Planning.** "All languages" makes one planner call for the plan and one for every 14 languages: up to about 150 s of
  calls plus the model lookups. The worker's lease is 122 s and was not renewed, so another worker could take the job
  and pay for the same plan again. The added-languages option starts right after the plan and had the same gap.
- **Report length.** An admin may let a report have up to 2,000,000 characters. chat-service read a stored report back
  up to 500,000 and cut the rest without a word ("Use in a new chat"). At the default of 400,000 nothing was cut.

## Now

- The lease is renewed before every model lookup and every planning call, including the added-languages option and the gap round
  (`renewSliceLease`). A job that was taken over, cancelled or told to finish pays for no further planning call.
- `DEEP_RESEARCH_REPORT_CHARS_CEILING` (`@claw/shared-types`) is the one ceiling: the setting's maximum, the edit body
  and what chat-service reads back.

## Checked and not changed

- **The write-back.** Its body limit is already sized in bytes for 2,000,000 non-Latin characters.
- **A paused job past its 24 hours.** This is the rule, not a fault: a pause must last its full time even for a job that
  ran for hours. The pause has its own stored deadline and ends there as "Finish now", settled once, or refunded when
  nothing was searched. A new test pins a job paused in its last hour.

## Left open

- A worker that dies during planning still pays for the plan again when the job is picked up: the planner's calls have a
  random marker in the prompt, so they get a new operation id.
- An admin who sets the planner call time above the lease brings the gap back for a single call.

## Rollback

Code only, no migration, no stored format change.

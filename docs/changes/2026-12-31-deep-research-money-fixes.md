# Deep research: twelve money gaps of the pause and the top-up closed (dark)

Date: 2026-12-31. Services: auth-service, research-service, chat-service, shared types, setting texts. Found by a money review of
[pause, top-up and report money](2026-12-30-deep-research-pause-topup-report-money.md) before anything was switched on.

## Before and now

| Before                                                                             | Now                                                                                                                                                    |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A late report could keep money of a job already given back                         | A given-back job stays given back; asked again, auth-service finishes the same refund                                                                  |
| A writer near the end of its time lost its sections and the whole job was returned | It is told once, gets no new paid call, and has one retry time to send what it has                                                                     |
| Cancelling during a report call made the platform pay for it                       | The owner's own stop is told apart; tokens the provider reported are charged                                                                           |
| A top-up and a second limit had no smallest or largest amount                      | New setting `auth.deepResearchTopUpMinMicroUsd`; the whole budget stays under `auth.deepResearchBudgetMaxMicroUsd`, the second limit from the start on |
| The answer to a report-call request could be lost and its money stay held          | The same request gets the same grant; one that never arrives is given back by its operation                                                            |
| A top-up did not raise the money kept for the report                               | It grows by the same share as the job's own limit                                                                                                      |
| Two top-ups at once could pass the platform's monthly limit                        | Checked under the lock that starts use; a top-up being asked for counts                                                                                |
| A job waiting for an answer about its top-up could wait for ever                   | At the decision deadline it is asked once more, then ends with its report                                                                              |
| A suspended account, or one whose plan lost Deep research, could still top up      | Refused (`NOT_ALLOWED`), nothing charged                                                                                                               |
| A search booked after the end was charged but not counted for its option           | One rule: `settledAt` is set only when the cost reached the job, and every total reads it                                                              |
| A charge landing after its top-up was refused and the job closed could stay taken  | A sweep looks once at every refused top-up and gives such a charge back                                                                                |
| Report calls were missing from the month's spend row                               | They are added to it                                                                                                                                   |

## Why

The person pays for what was used and nothing else; what the platform cannot account for is the platform's cost.

## Not decided, so not changed

Both were decided later the same day: [the job itself pays its full price too, also on a cancel](2026-12-31-deep-research-full-price-of-the-job.md), and the delivery test stays together.

- The full price above the 50% line applies to **options** only. Whether it should also apply to the job's own part is for the owner.
- The 30% delivery test adds the job's own searches and its options' units. Whether they should be judged apart is for the owner.

## Rollback

One additive column (`refund_checked_at`) and one index. Older images ignore both. No rule 2 job can start yet, so no money is in flight.

## Left open

- chat-service away for the whole last call: the job is still returned in full, although work was done.
- A stop in chat before the first section is finished ends as "failed", so everything is returned.
- A job writing its report counts what it cost, not what its report may still cost, against the platform's monthly limit.
- A request for a report call that reaches research-service after chat gave it up keeps its hold until the booking wait ends.

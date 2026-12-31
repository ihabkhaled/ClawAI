# Credit: a hold is split again when parallel holds emptied the plan grant

Date: 2026-12-31. Service: auth-service. Every paid surface uses this hold.

## Before

- A hold is split between the plan grant and bought credit from a read taken before the atomic Redis step.
- Holds taken in between could empty the grant. The atomic step then refused on `CREDIT_GRANT`, although bought credit
  covered the hold, and the user was told there was no credit.
- Seen in the load lane: 1 of 15 parallel paid starts refused with about $70 of credit left.

## Now

A refusal on the grant window reads the counters again and splits again, at most `CREDIT_HOLD_SPLIT_TRIES` times. The
atomic step still decides, so nothing can be spent twice or beyond the balance.

## Left open

A hold that is taken **and settled** by another call between this call's wallet read and its atomic step still ends in a
refusal (the hold is undone as overdrawn). It is rarer and moves no money; pressing again reads the new balance.

## Rollback

Code only, no migration and no stored format change.

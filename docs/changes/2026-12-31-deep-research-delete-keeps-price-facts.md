# Deep research: removing a job keeps the counts it is priced on

Date: 2026-12-31. Service: research-service.

## Before

- A delete by the owner, or an account deletion that keeps a row for a newer price rule, emptied `planState`.
- The newer price rules read the answered and failed searches and each option's units from it.
- A job removed before its settlement was therefore priced on zeros: what was owed could change, in either direction.
  A test job with 1 answered search of 7 counted read as 0 of 0.
- The newer price rules are not switched on, so no live charge was affected.

## Now

- A removal keeps the numbers of the plan state and drops every query, language and provider name.
- A repeatable heavy-load and crash lane with the real money ledger is in `scripts/qa/deep-research-load/`.

## Why

Deleting a report must never change what the job costs.

## Rollback

No migration. An older image wipes the column again on removal; rows already kept stay readable.

## Left open

Account deletion still removes auth-service admission rows, so an open job of a deleted user answers "unknown request".

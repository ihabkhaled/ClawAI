# 2026-12-31: past the full-price share, Deep research charges the full price of the job itself, also on a cancel

Owner decisions, 2026-12-31: above the full-price share the full amount is taken, and cancelling is never compensated. Built, not in use: it belongs to price rule 2, which no image runs yet.

## Before

Above the full-price share (admin setting, seeded 50%) only an **option** paid its full price, and only in a delivered report. The
job itself always paid its use. The owner's cancel paid exactly the use.

## After

1. When more than the full-price share of the **job itself** or of an **option** is used, that part's full price is charged: in a delivered
   report and on a cancel. Each part is compared with its own price.
   Exactly on the share still pays the use. The setting is the same, `auth.deepResearchOptionFullPriceBps`.
2. The job's own price is the accepted limit plus top-ups, less the options. A top-up is therefore part of what is charged in full.
3. New for options: a cancel follows the same line. It used to charge exactly their use.
4. The success test (seeded 30%) still counts the job's searches and the options' units together. At or under it a delivered report
   returns everything.
5. **A failure of ours never leads to the full price.** On a cancel at or under the success share every part pays only its
   use. A part with none of its own searches or units answered never pays in full either.
6. The rules box, the cancel question, the terms, refund and Deep research pages and the job's money block say this in 13 languages,
   with the shares read from the settings.

## What "used" means

Only calls that were settled: answered searches, reads and report calls whose tokens the provider reported. Failed, timed-out and
unanswered calls are not counted.

One gap was found and closed: when one engine page took several requests and the page was answered, all of them were booked to
the owner, the failed ones too, and also requests to the free engines asked in the vendor's place. The adapter now names those and
the ledger leaves them out (`onNetworkCallUnpaid`). The platform still sees them in its own totals.

## Example with a limit of $6, no options and the seeded shares

| Used        | Delivered | Cancelled |
| ----------- | --------- | --------- |
| $1.80 (30%) | $1.80     | $1.80     |
| $3.00 (50%) | $3.00     | $3.00     |
| $3.01       | $6.00     | $6.00     |

An option of $1 on a cancel: $0.50 used costs $0.50, $0.51 used costs $1.00.

"Used" is money; the success test counts searches. They are two different shares.

## Deploy

auth-service, research-service and the web app in one release. A job settles under the code that runs at its end, so ship this before
the price switch, never after the first paid job of rule 2. Rollback: revert; no storage changed.

Decision: [ADR-347](../13-adr/adr-347-a-new-deep-research-price-rule-lands-dark-behind-version-fences.md), decisions 15 to 17.

Stale when: a settlement rule changes.

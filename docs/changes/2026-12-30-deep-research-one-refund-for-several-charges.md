# A Deep research job with several charges is refunded once

Date: 2026-12-30. Service: auth-service.

## Before

The refund of a bought budget planned each charge on its own and spread the kept part in the order the ledger was read. With one
charge that is right. With a second one, a top-up, two settlements at the same moment could each return the unused part from a
different charge, and a repeat with a smaller spend returned more. On a real database a user who owed $7.50 of made-up credit
paid $4.50. The kept part could also come from bought credit while plan credit was returned.

No user was affected: nothing starts a top-up yet, so every job has one charge.

## After

- What the job keeps is stored on its row in the transaction that ends it, and every repeat uses that amount.
- The budget and all its top-ups are refunded in one batch under one key per job and attempt. A second batch is refused whole.
- Plan credit of every charge is kept before any bought credit, so the user gets back the credit worth most.
- A job that delivered waits while a top-up is still undecided. A job that failed returns every settled charge.

**Nothing changes for a job that exists today:** same amounts, same ledger key, no migration.

## Why the old key stays for one charge

During a rollout an older and a newer image can settle the same job. Both write `job-refund:<reservationId>`, so only one lands.

## Left open

- The top-up itself is not built. It must lock the row, find it ACTIVE before it counts, and return its own charge when refused.
- The price lines of a job are not stored yet; only the kept amount is.

Details: [auth guide](../04-backend/service-guide-auth.md#one-refund-for-a-job-with-several-charges-2026-12-30). Proof:
[QA record](../qa-evidence/2026-12-30-deep-research-one-refund-for-several-charges.md).

# Deep research: each report has its own expiry date, and old reports stay readable

Date: 2026-12-31. Services: auth-service, research-service, web.

## Before

- The sweep deleted a finished job by today's platform number (90 days), so lowering it deleted older reports early.
- The per-plan retention settings and the columns for a job's days and date existed and nothing wrote or read them.
- An expired report stayed readable until the sweep reached it.
- A person whose plan has no Deep research lost the menu entry, and with it the way to their old reports.

## Now

- A wallet admission freezes the days (plan value, else the plan's setting); the quote states them.
- Every finished job gets its date once; older jobs are dated by the first sweep with the number then in force.
- Owner reads refuse an expired report at once; the cleanup empties it, never before settlement, keeping the money record.
- The menu entry stays for somebody with a report to open; the report page says until when it is kept.

## Why

A report somebody was promised must not disappear early, and one past its promise must not be readable.

## Rollback

Two additive migrations. An older image ignores the new dates and sweeps by the platform number again.

## Left open

The copy of a report in a chat message is not removed at expiry. No notice before expiry. The admin plan form has no
retention field yet. Plan cards, terms and marketing do not state the days yet. The quote screen does not show them yet.

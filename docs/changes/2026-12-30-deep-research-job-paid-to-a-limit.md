# Deep research: a job paid up to an accepted limit, from start to refund (dark)

Date: 2026-12-30. Services: auth-service, research-service, web text. A money change: have it reviewed before it lands.

## Before

- The new price rule was pure functions, storage and version fences. No code started, ended or showed a job under it.
- The cancel text said a stopped report is not compensated, not that the charged part never comes back.

## Now

- **auth-service** can start such a job (whole budget charged, terms and price lines frozen on the row), end it, and work out
  the money its owner sees (`POST internal/deep-research/money`).
- **Who caused the end decides the charge.** A cancel: exactly what was used, never compensated. A delivered report: what was
  used, or an option's whole price past its full-price share; nothing when too few searches were answered. Our failure:
  nothing. An option that failed entirely: nothing.
- **research-service** sends why the job ended and what each part did, stores the rule on the job, and adds `money` and `pause` to
  the job view.
- **Web:** the cancel sentence says in 13 languages that a charge for work done is never returned.
- **Nothing runs under the rule yet.** Both services still list rule 1 only, so today's jobs are charged, settled and shown as before.

## Why

The owner's order of 30 December: whoever caused the end carries it, and the person can read it before paying.

## Rollback

No migration and no new setting. The previous image ignores the new optional fields. Keep both services on one release before
the rule is switched on.

## Left open

The deploy floor, the quote and option picker, a cap for each option while the job runs, pauses and top-ups, the report writer's
own money, the expiry of returned plan credit, and the switch itself. The admin page's refund figure does not see a
report returned for too few answers.

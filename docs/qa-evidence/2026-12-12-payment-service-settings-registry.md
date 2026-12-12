# QA evidence - payment-service hosts its own settings registry with five first keys

Batch: payment-service registry (ADR-297): checkout session lifetime, plan-catalog timeout, outbox and invoice batch sizes, admin invoice list size
Date: 2026-12-12
Commits: deee46e5c (payment registry slice)
Verdict: PARTIAL

Scope: payment gets the same registry as auth (two additive tables, boot seed, cached reader, admin routes under /admin/billing, metrics and alerts) and five constants become keys whose defaults equal the old values. Two read-only reviewers (money and security, deploy and wiring) checked it; their findings were fixed. No live payment database, gateway or running payment container was used, so the live lanes are NOT_RUN with the reason.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | payment-service full vitest 137 files, 1,151 tests pass; frontend constants and admin tests 124 files, 2,228 pass; observability-stack node test 27 of 27                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean for payment-service; eslint 0 errors on the changed folders; promtool test rules and check rules pass on the new rule file (5 rules, via the prod Prometheus image)                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the dev payment-service image was not rebuilt with the new package; the auth registry routes were proven live the same day, the payment ones share the shared package                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the generic page works at /admin/settings/payment only once the payment image runs the new routes; the page itself was proven live for auth                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers the payment registry                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | read needs ADMIN_SYSTEM_VIEW, write needs ADMIN_SETTINGS_MANAGE, class is ADMIN only; the money reviewer verified the guards; controller specs cover each refusal                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no new screen; the generic page was checked on three widths and RTL for auth                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | acceptance is an admin retuning the checkout lifetime and a new session taking it, which needs the live payment stack and a gateway                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every operational number is an editable setting; defaults equal the deleted constants (spec pins each); a session already open keeps the expiry stored on its row                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the lifetime key is Dangerous and fail-closed with bounds of 10 minutes to 2 hours; the reviewer found the batch ceilings too high against the locks (outbox 300 s, invoice 30 s) and they were cut to 100 and 30 |
| L11  | Regression (neighbouring features still work)                           | PASS           | the whole payment suite passes, including checkout, top-up, card setup, outbox, invoice delivery and account erasure; the exception filter only adds a 503 for an unavailable setting                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | actor from the token, never the body; reason required; the audit line carries keys and numbers only; no card data, no secret-shaped literal, no float money; the metrics route has no nginx location              |
| L13  | Performance and accessibility                                           | NOT_RUN        | settings are read from a cached table; no load test was run                                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text added beyond the generic page, whose strings already exist                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-297 (trade-off note, panel findings), payment CLAUDE and guide, metrics doc, adr-index and generated knowledge updated; ci:parity and gates run in the receipt                                                |

## Findings

- The panel cut two ceilings that outlived their locks (outbox 500 to 100, invoice 100 to 30), mapped an unloaded fail-closed key to 503 instead of a bare 500, and the reset-version fix (a re-created key starts above its history) was mirrored here.
- A reviewer claimed the dangerous-change alert misses a key's first change; the sink already emits a zero sample for every key, so it was not changed.

## Open gaps

- Not run against a live payment database or the admin routes; the migration is additive and idempotent but was not applied anywhere.
- Prometheus needs a recreate to pick up the new scrape job.
- DELETE accepts no expectedVersion (same as auth); a blind reset of a dangerous key is possible for an admin.
- BILLING_GRACE_PERIOD_MS stays an environment variable (follow-up slice).

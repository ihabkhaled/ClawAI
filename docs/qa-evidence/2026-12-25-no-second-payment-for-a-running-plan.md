# QA evidence - no-second-payment-for-a-running-plan

Batch: no-second-payment-for-a-running-plan
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Linux container: payment-service 142 files passed, 4 skipped (Postgres specs), 1252 tests passed, 46 skipped. On a throwaway postgres:16 with made-up rows, all migrations applied: second-purchase 13/13, activation-hardening 5/5, grace 6/6, refund-races 22/22 (40 rounds per race). Frontend: 136 files, 6176 passed (billing, i18n, registry text guard) |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | partly done: payment `tsc` typecheck and build exit 0, frontend typecheck clean, `oxlint --type-aware` 0 warnings and prettier clean on the changed files of both. The frontend production build was not run                                                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running local stack carries this code and PayPal/Paymob credentials would be needed; production was off limits. Closes with a local stack and sandbox gateways                                                                                                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no local UI with this code; the admin badge and the refusal message are covered by component and utility tests only                                                                                                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec drives checkout against a gateway; none was run                                                                                                                                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | the admin refund routes and their permission are unchanged; no role walk was run against a live stack                                                                                                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | needs L04; the new badge sits in an existing wrapping row                                                                                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | the acceptance walk needs the browser lane L04, which was not run here                                                                                                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | each asked behaviour has a test: refusal before money (active, cancel-at-period-end, past-due), replay, buy again after paid time, plan change open, two tabs on PayPal and Paymob, visible bounded refund (`second-purchase.spec.ts`, `second-purchase.postgres.spec.ts`)                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | the refusal message names no price, rate or limit; refunds return the captured amount (asserted 1999 of 1999); the setting text "12 attempts take about 7 hours" equals 1+2+4+8+16+32+64x5 = 447 minutes at the default base delay; `npm run tunables:check`: OK, no new tunable constant                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS    | full payment-service suite 1252 passed (upgrade, top-up, webhook, reconciliation, scheduled downgrade included); frontend as in L01                                                                                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Replay, double-submit and race abuse run through the real services on Postgres (L01). No role walk against a live stack                                                                                                                                                                                   |
| L13  | Performance and accessibility                                           | NOT_RUN | no load or accessibility run; the admin list now runs two bounded queries (50 rows each)                                                                                                                                                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | new texts in 13 locales (refusal message, two refund badges, one setting); frontend typecheck proves the key shape; registry text guard tests pass. The one failing key-reference test is not from this change                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | payment CLAUDE.md, payment service guide, threat model and registry settings guide updated; nothing committed or pushed, so no GitHub gate was read                                                                                                                                                                                                            |

## Findings

- Fixed: hardening of payment activation, refunds, gateway callbacks and reconciliation, each with a test that failed first. Details are kept out of this record until released.
- Changed (owner decision 2026-12-25): a hand refund of a top-up is capped at the unspent bought credit.
- Changed (2026-12-25): grace is not paid time, so a customer in grace can buy again.
- Changed (2026-12-25): a plan change needs paid time left and an upgrade keeps the billing period, said on screen before a click.
- Added: `paidPeriodStart` / `paidPeriodEnd` on the activated, upgraded and downgraded events. Auth and audit on origin/main ignore unknown fields.
- Checked: payment-service coverage lines 85.5, branches 81.6, functions 83.2; CI floor is 80 / 77 / 77 (92 is the declared target, not yet enforced).
- Open: known open points are recorded internally.

## Open gaps

- L02 frontend build, L15 GitHub gates: the lead, at landing.
- L03, L04, L05, L06, L07, L08: the lead or QA agent, on a local stack with sandbox gateways.
- L13: the QA agent, with L04.

All test data was made up; the throwaway database container was removed.

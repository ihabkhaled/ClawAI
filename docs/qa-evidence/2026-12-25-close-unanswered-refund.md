# QA evidence - close-unanswered-refund

Batch: close-unanswered-refund
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Linux container: the new request-body spec, the new Postgres spec (including two admins at once), the refund unit specs and the refund dialog spec |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | hook rehearsal of the stacked batches, payment build and tunables:check                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no local stack with gateway credentials; production was off limits                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no local UI with this code; the dialog is covered by component tests only                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec drives refunds against a gateway                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | the new routes sit on the controller that already requires the plan-management permission; no role walk on a live stack                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no local UI runs this code, so no width or RTL walk was possible                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | the walk needs the browser lane, which was not run for this batch                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | an admin records what the gateway dashboard shows; only an unanswered refund can be closed; one of two admins counts                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | the action never sends money and calls no gateway refund; a reference and a note are stored                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS    | the existing payment unit specs pass with the change                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | permission guard, strict body schema and audit line are in place; no live authorization walk was run                                               |
| L13  | Performance and accessibility                                           | NOT_RUN | no load or accessibility run                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | new texts in 13 locales; frontend typecheck proves the key shape                                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | payment CLAUDE.md, service guide, billing runbook and types README updated; nothing pushed                                                         |

## Open gaps

- L03 to L08, L12, L13: on a local stack with sandbox gateways.
- L15 GitHub gates: at landing.

All test data was made up.

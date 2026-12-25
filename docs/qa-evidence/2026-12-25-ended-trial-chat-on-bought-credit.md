# QA evidence - ended-trial-chat-on-bought-credit

Batch: chat-service and memory-service - a plain chat turn of an ended trial is paid from bought credit
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Red first. vitest chat-service modules/chat-messages 564 files 9108+ passed; memory-service modules/memory                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit chat-service and memory-service; commit hooks                                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | One full turn across auth, routing and chat was not run; needs the deploy and charging on                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Not looked at in a browser                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers an ended trial                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | vitest access-control.ended-trial and chat-messages.credit-turn; a live trial never reaches the new branch                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No frontend change                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Charging is off in production                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL           | Plain send and regenerate on AUTO or a picked model; research, modes and other routing modes stay refused                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | vitest credit-bought-continuation.postgres: held, then the second call refused; settle and release covered in the same spec |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest chat-service modules/chat-messages all passing                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Strict by default; the credit read only inside a payable turn                                                               |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One extra entitlements read per check, ended trials only                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new text                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated; no GitHub run yet                                                                                             |

## Findings

1. Local routing analysis and other local-model side steps of a carried turn run on our hardware unheld.

## Open gaps

L03, L04, L08: after the deploy. L09: research, modes.

Review fix: the plan's own feature gates and the bought-credit unlock are off too; red first, then vitest
chat-service modules/chat-messages passed.

r35i, full turn on a local stack (real auth, chat, routing; fake model; throwaway databases), `node r35turn.mjs`, 2026-12-25:

- Ended trial, 500000 micro-USD bought, picked gpt-5-mini: held 65693, released, charged 4250; wallet 495750, reserved 0, grant 0.
- Credit 0, open chat: send refused `PLAN_TRIAL_EXPIRED`. Credit 500: answer says credit is used up, nothing charged.
- AUTO with credit: refused. Charging off with credit: new chat and send refused, nothing charged.
- Found and fixed here: a buyer could not open a new chat. vitest daily-limit.ended-trial: 1 failed before the fix, 3 passed after.

AUTO and regenerate, same day: 12 tests failed before the change. After it vitest chat-service modules/chat-messages
passed. The mode is taken from the thread or the first answer, not only the request, and a local model reserve of an
ended trial is refused even outside a carried turn (both found in review). No full-stack run of AUTO or regenerate
with credit: the r35i "AUTO with credit: refused" line above is from before this change. A metered router call is held
by routing-service.

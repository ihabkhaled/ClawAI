# QA evidence - refund-answers-and-late-events

Batch: refund-answers-and-late-events
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Linux container, exactly the packed files on top of the previous payment batch: payment-service unit specs 1260 passed; the five Postgres specs pass one at a time on a throwaway database; frontend refund, billing, i18n and registry specs 4616 passed (one needed a longer timeout on a loaded machine) |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | partly done: payment and frontend typecheck clean, oxlint 0 errors on the changed files, prettier clean. No production build was run for this batch                                                                                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running local stack carries this code and gateway credentials would be needed; production was off limits                                                                                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no local UI with this code; the badge, the retry button and the messages are covered by component and utility tests only                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec drives refunds against a gateway; none was run                                                                                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | routes and permissions are unchanged; no role walk was run against a live stack                                                                                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | needs L04; the new badge sits in an existing wrapping row                                                                                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | the acceptance walk needs the browser lane L04, which was not run here                                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | each asked behaviour has a Postgres test that failed first (7 of 8 red before the change, the eighth pins unchanged behaviour)                                                                                                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | no new money path sends anything back by itself; the existing refund path was extended. No price, rate or limit appears in the new messages                                                                                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS    | full payment-service suite and the earlier Postgres specs pass with the change                                                                                                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | no route, permission, input or secret changed; security:check was not rerun for this batch                                                                                                                                                                                                                  |
| L13  | Performance and accessibility                                           | NOT_RUN | no load or accessibility run                                                                                                                                                                                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | three new texts in 13 locales; frontend typecheck proves the key shape and the i18n specs pass                                                                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | payment CLAUDE.md, payment service guide, billing runbook and types README updated; nothing pushed, so no GitHub gate was read                                                                                                                                                                              |

## Findings

- Fixed: further hardening of refunds and payment events, each with a test that failed first. Details are kept out of this record until released.
- Open: known open points are recorded internally.

## Open gaps

- L02 production build, L15 GitHub gates: the lead, at landing.
- L03, L04, L05, L06, L07, L08: the lead or QA agent, on a local stack with sandbox gateways.
- L12, L13: the QA agent, with L04.

All test data was made up.

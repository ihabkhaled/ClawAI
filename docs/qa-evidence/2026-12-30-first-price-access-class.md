# QA evidence - first-price-access-class

Batch: first-price-access-class
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

A model's first price was classed STANDARD by default. It now takes its class from the price (ADR-339).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | routing vitest model-cost, synced and shown-price: 21 files, 386 tests; frontend model-cost and i18n: 88 files |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean on routing-service and frontend; lint by the commit hooks                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed yet; no new model was priced on a live stack                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the price dialog of an unpriced model was not opened in a browser                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers publishing a price                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | the class decides plan access; specs cover FREE, CHEAP, STANDARD, PREMIUM, ULTRA and an administrator's choice |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | one placeholder in an existing field                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the deploy                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | price decides both ways; per-unit and unpriced stay STANDARD; an existing class never moves                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | access widens for new cheap models only; no rate and no past charge changes; stated in ADR-339                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | the model-cost specs pass; the two that pinned the old STANDARD default were updated to the new rule           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no new route or input; the admin publish keeps its permission; security:check 7 PASS                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one comparison per publish                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | one new admin text in 13 locales; frontend i18n tests passed                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated; GitHub checks are read after the push                                                            |

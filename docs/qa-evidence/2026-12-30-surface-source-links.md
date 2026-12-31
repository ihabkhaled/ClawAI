# QA evidence - surface-source-links

Batch: surface-source-links
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Compare and lab answers store the numbered sources their `[n]` marks link through (ADR-348).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-messages module 9674 passed, 13 skipped; related frontend 37 passed                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat and frontend tsc and oxlint on changed files clean; build is left to the push hooks          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no stack was started from the throwaway copy                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no stack was started from the throwaway copy                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | needs a running stack                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | the chip is the one normal chat already draws; widths need a browser                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack and a paid research run                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every surface manager stores the list; gap and follow-up numbering decided in ADR-348             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no price, limit, model call or claim changed                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | whole chat-messages module passes                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | only http and https sources become links (existing chip); list bounded; no new route or byte path |
| L13  | Performance and accessibility                                           | PASS           | bounded at 200 sources; the existing labelled chip is reused                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new or changed string                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs are in the change; GitHub checks are read after the push                                     |

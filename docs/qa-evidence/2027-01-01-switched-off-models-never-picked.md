# QA evidence - switched-off models are never picked

Batch: switched-off-models-never-picked
Date: 2027-01-01
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                                                                                                                                                             |
| ---- | -------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests       | PASS           | vitest: auth entitlements and plans 886 passed, 53 skipped (they need PostgreSQL); chat services and routing fields 871 passed, 1 skipped; routing plan gate, candidates and utilities 1142; shared-entitlements 324; 0 failed |
| L02  | Typecheck, lint and build        | PASS           | tsc clean in auth, chat and routing; oxlint --quiet clean on the changed files; no production build here (GitHub CI)                                                                                                           |
| L03  | Manual API test                  | NOT_RUN        | no call to a running stack                                                                                                                                                                                                     |
| L04  | Manual browser test              | NOT_RUN        | no stack started; the model pickers should no longer list a switched-off model, not looked at                                                                                                                                  |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers | PASS           | specs only: all 7 seeded plans refuse a switched-off model with and without bought credit; administrators read no rows                                                                                                         |
| L07  | Device matrix                    | NOT_APPLICABLE | no UI code changed                                                                                                                                                                                                             |
| L08  | UAT                              | NOT_RUN        | needs a plan with a switched-off model on a running stack                                                                                                                                                                      |
| L09  | Product verification             | PASS           | failing first: 10 cases in auth, 2 in chat. The 2 routing cases passed at once: routing already honoured the list it was not sent                                                                                              |
| L10  | Business verification            | PASS           | the price rule and credit counting are unchanged; bought credit never opens a switched-off model                                                                                                                               |
| L11  | Regression                       | PASS           | existing specs of the touched folders pass; a plan with no rows sends the same lists as before                                                                                                                                 |
| L12  | Security                         | PASS           | the bypass is closed at the source for every gate, under every provider name; security:check 7 PASS, 0 FAIL, 0 SKIPPED; no live pentest                                                                                        |
| L13  | Performance and accessibility    | NOT_RUN        | no load run                                                                                                                                                                                                                    |
| L14  | i18n                             | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                            |
| L15  | Docs and GitHub gates            | NOT_RUN        | ADR-350, guides, plan specification and change record done; GitHub checks can only be read after the push                                                                                                                      |

## Findings

The gap was wider than recorded on 2026-12-31. auth-service dropped every switched-off row, so chat-service and
image-service never saw one either, and a pick by hand passed. The alias checks of that day only worked for rows that are
allowed but not for primary use.

## Open gaps

- L03, L04, L05, L08, L13: switch a model off on a test plan of a local stack, then send in Auto and look at the picker.
- L15: GitHub checks and the release, read right after the push (lead).

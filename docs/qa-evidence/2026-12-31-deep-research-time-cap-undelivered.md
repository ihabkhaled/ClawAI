# QA evidence - searches a time limit cut count as not delivered

Batch: deep-research-time-cap-undelivered
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                            |
| ---- | -------------------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | 2 new tests failed first; then research deep-research: 1311 passed, 151 skipped (no database) |
| L02  | Typecheck, lint and build        | PASS           | research typecheck and prettier in a copy; lint and build left to the hooks and CI            |
| L03  | Manual API test                  | NOT_RUN        | price rule 2 cannot be started on any image                                                   |
| L04  | Manual browser test              | NOT_APPLICABLE | no UI change                                                                                  |
| L05  | Automation e2e                   | NOT_RUN        | no time-capped run end to end                                                                 |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no authorization change                                                                       |
| L07  | Device matrix                    | NOT_APPLICABLE | no UI change                                                                                  |
| L08  | UAT                              | NOT_RUN        | the rule is switched off                                                                      |
| L09  | Product verification             | PASS           | 10 answered of 100 planned now counts 10 of 100                                               |
| L10  | Business verification            | PASS           | owner order 2026-12-31: a search that never ran is not delivered                              |
| L11  | Regression                       | PASS           | cancel, cost cap and provider outage counts unchanged by the existing tests                   |
| L12  | Security                         | PASS           | no new input, route or permission; the facts stay internal                                    |
| L13  | Performance and accessibility    | NOT_APPLICABLE | one set membership test; no UI                                                                |
| L14  | i18n                             | NOT_APPLICABLE | this change adds no user-facing text or locale key                                            |
| L15  | Docs and GitHub gates            | NOT_RUN        | research guide, change record and this record written; GitHub checks run after landing        |

## Findings

A time-capped job counted only the searches it had sent, so most of its planned work could be missing while it read as
fully delivered.

## Open gaps

- L03, L05, L08: a time-capped job under price rule 2, before the switch.

# QA evidence - New Year date bugs

Batch: new-year-date-bugs
Date: 2027-01-01
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                                                                                    |
| ---- | -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | vitest: watchdog log parsers 41, auth allowance concurrency 36, chat and video specs 466 passed, 3 skipped; node --test isolation hygiene 2; 0 failed |
| L02  | Typecheck, lint and build        | PASS           | tsc --noEmit clean in claw-security-watchdog; lint runs in the commit hooks; no production build here (GitHub CI)                                     |
| L03  | Manual API test                  | NOT_RUN        | the parser is fed by the host auth log, no endpoint to call                                                                                           |
| L04  | Manual browser test              | NOT_APPLICABLE | no UI code changed                                                                                                                                    |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                                                                            |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no authorization code changed                                                                                                                         |
| L07  | Device matrix                    | NOT_APPLICABLE | no UI code changed                                                                                                                                    |
| L08  | UAT                              | NOT_RUN        | needs a December syslog line read by a running watchdog in January                                                                                    |
| L09  | Product verification             | PASS           | a December line read in January keeps the old year (new parser specs)                                                                                 |
| L10  | Business verification            | NOT_APPLICABLE | no money, limit or public claim changed                                                                                                               |
| L11  | Regression                       | PASS           | existing specs of the touched folders pass                                                                                                            |
| L12  | Security                         | PASS           | security:check 7 PASS, 0 FAIL, 0 SKIPPED; the change keeps sign-in events dated correctly; no live pentest                                            |
| L13  | Performance and accessibility    | NOT_RUN        | no load run                                                                                                                                           |
| L14  | i18n                             | NOT_APPLICABLE | no user-facing text                                                                                                                                   |
| L15  | Docs and GitHub gates            | NOT_RUN        | watchdog notes and rules/22 updated; GitHub checks can only be read after the push                                                                    |

## Findings

Syslog lines carry no year, so a 31 December line read in January was dated eleven months ahead. Three test files mixed
fixed dates with the real clock, or used a model date that ends on 6 January.

## Open gaps

- L03, L05, L08, L13: not run; the next watchdog pass on a running stack closes L08.
- L15: GitHub checks, read right after the push (lead).
- The separate clawai-security-watchdog repository does not have the parser fix yet.

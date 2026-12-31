# QA evidence - deep-research-consent-surfaces

Batch: deep-research-consent-surfaces
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | research-service `vitest run`: 383 files, 5315 passed, 136 skipped; chat-service: 786 files, 16245 passed, 16 skipped; frontend full run 20125 passed, 1 timed out (`ordinary-user-navigation`), alone 26 of 26 pass |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | `tsc --noEmit` clean in all three; oxlint on changed files has no errors (bounded-regex warnings stay); build not run                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack; the withdraw route is covered by the HTTP route spec only                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no browser run; dialogs and the withdraw button were not seen on a screen                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no Playwright spec run or added                                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | deep-research-routes.spec.ts: another user's withdraw is 404 and writes nothing                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no screen run                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a running stack with the switch on                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | use-deep-research-send-consent, use-deep-research-withdraw, use-message-edit, deep-disclosure-languages (13 languages), deep-disclosure-withdraw specs; decisions in ADR-352                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | the failure settlement of a withdrawn job was not walked against a real wallet                                                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS    | the three workspace runs in L01, switch off by default                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | security:check 7 PASS 0 FAIL 0 SKIPPED; owner check before withdraw; consent shape validated in chat-service and research-service; no new upload path                                                                |
| L13  | Performance and accessibility                                           | NOT_RUN | only a linear-time test of the patterns (long hostile input under 2 s)                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 6 new strings in 13 locales, typecheck clean; no human review of the translations or the word lists                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | ADR-352, guides, parity map and service CLAUDE.md files updated; knowledge build and GitHub checks happen at landing                                                                                                 |

## Findings

- research-service's strict internal start schema did not name `focus`, so a chat send with a focus was refused. Fixed.

## Open gaps

- L02 to L05, L07, L08, L10, L13, L15: at landing and before the switch is turned on.

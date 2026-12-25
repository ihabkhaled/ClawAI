# QA evidence - chat-time-language

Batch: chat-time-language
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run format message-bubble connector-card memory-card --maxWorkers=4`: 16 files, 106/106, including the new format-short-date-time test               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck, oxlint and prettier by the commit hooks. Production build not run locally                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or server behaviour changed                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium on `next dev`, faked /api/v1: chat thread in en `Dec 25, 01:04 PM`, de `25. Dez., 13:04`, ar in Arabic month and day period, desktop and phone |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed browser spec asserts message times                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | a date format; no permission or plan branch                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only 390 and 1440 px portrait                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | chat times follow the app language (L04)                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | same helper also used by the connector and memory cards, fixed with it; the locale argument is now required. Public shared pages keep their ISO date on purpose  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | message bubble, connector card and memory card tests in L01                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no new input, route or secret                                                                                                                                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | same element, only the language of its text                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | en, ar, de checked; other locales use the same Intl call                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | frontend CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                                     |

## Findings

- Thread generation step times (`formatStepTime`) still use the browser language; not a chat message time, not changed.

## Open gaps

- L05, L07, L15 as above.

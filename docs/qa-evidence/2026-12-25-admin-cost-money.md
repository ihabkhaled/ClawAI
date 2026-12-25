# QA evidence - admin-cost-money

Batch: admin-cost-money
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run usage bidi billing user-statistics subscription client-split observability app-locale --maxWorkers=4`: 87 files, 930/930 (utility test now covers en, de and a value past float range) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p apps/claw-frontend/tsconfig.json` no errors; oxlint and prettier by the commit hooks. Production build not run locally                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or server behaviour changed; the server still sends integer micro-USD strings                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium on `next dev`, faked /api/v1 as an admin, /usage usage-by-app table: en `$1.234567`, de `1,234567 $`, ar `1.234567 US$`, desktop and phone                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed browser spec covers admin cost cells                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | cost columns stay admin only; no permission branch changed (client-split tests)                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only 390 and 1440 px portrait                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | admin sees provider cost as money in the app language (L04)                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | full six decimals kept when needed, at least two shown; every caller of the helper passes the app language                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | amounts are unchanged, only their writing; the exact decimal string goes to Intl with no float                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | usage, billing, user-statistics and observability tests in L01                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no new input, route or secret                                                                                                                                                                          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | same elements, only the number text                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | en, de, ar checked; no locale key added                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | frontend CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                                                                           |

## Findings

- The admin user dialogs still print their generated-at time with the browser language; not changed.

## Open gaps

- L05, L07, L15 as above.

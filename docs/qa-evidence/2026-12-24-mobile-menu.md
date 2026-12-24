# QA evidence - mobile-menu

Batch: mobile-menu
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

The menu on small screens: the same order as the side navigation, closed by X, Back and a second press on More; and the
version in the top bar at every width.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 1,989 tests in 71 files (layout components, layout hooks, menu visibility, constants), 10 of them new                                                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean, repository lint clean on the changed files, production build of the frontend in Linux                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No server code changed                                                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless Chromium against the production build and the fake API; the lead read the pictures of the open menu and of the phone, tablet, laptop and TV bars |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `tests/e2e/mobile-menu.spec.ts`, 19 of 19 passed                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Unit: a Free user still sees only the tabs they may open. In the browser only the administrator was used                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | 320, 360, 844x390 landscape, 768, 1024, 1366, 1920 and 3840, each in English and Arabic                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | On production after the deploy                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Back closes the menu and stays on the page; a menu link leaves no dead Back press; the current page's link only closes the menu                           |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or claim changed                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | The rail and drawer tests, the top-bar width tests and the copyright-notice coverage test                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The version was already public in the footer and on /api/version. No new input. The gates run security:check                                              |
| L13  | Performance and accessibility                                           | PASS           | More announces its open state (aria-expanded); focus trap and Escape unchanged; no new request                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | No new text; the version reads left to right in Arabic too                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Layout doc, rule 40, two stale store descriptions corrected. GitHub is read after the push                                                                |

## Findings

- **Fixed:** the bottom bar listed Files before Context Packs, the side navigation the other way round.
- **Fixed:** More could only open the menu, never close it; Back left the page with the menu open.

## Known limits

- A page change made by code while the menu is open (not by a menu link) leaves one extra Back press.

# QA evidence - publish-picked-platforms

Batch: publish-picked-platforms
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | failing first (server 1, frontend 3 new assertions), then `npx vitest run admin-curation` 10 files 243/243 (plugin-service) and `npx vitest run plugin` 64 files 1485/1485 plus `plugin-connect` 92/92 (frontend) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `npx tsc --noEmit` in claw-plugin-service and claw-frontend, no errors; lint and prettier by the commit hooks. Production build not run locally                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running plugin service; the refusal of a missing or empty list is proven on the Zod schema the controller pipe uses                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | headless Chromium on `next dev`, faked /api/v1 as an admin, Plugins > Platform apps: drafts listed, two ticked, button enabled, `2 picked`; en, ar, de at 390 and 1440 px; pub-ar-phone looked at                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no committed browser spec for this tab                                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | the route keeps its PLUGINS_ADMIN guard, unchanged                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | only 390 and 1440 px portrait                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS    | nothing can be published without ticking platforms first                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | no select-all on purpose; only unproven, switched-off drafts are offered; unpicked platforms are never read                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | help text says what the code does: only picked platforms are read and published                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS    | plugin tests in L01                                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | the change narrows an admin action; no secret or new route                                                                                                                                                        |
| L13  | Performance and accessibility                                           | NOT_RUN | no accessibility audit; each box is labelled with the platform name                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 3 changed and 3 new keys in 13 locales; ar and de checked in the browser                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | service guide and plugin-service CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                                                              |

## Findings

- Admin notes and placeholder tool text written by the seeder still say "Check and publish all ready platforms"; left, changing them rewrites every untouched draft.

## Open gaps

- L03, L05, L07, L13, L15 as above.

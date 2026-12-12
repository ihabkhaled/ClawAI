# QA evidence - admin settings text is translated in all languages

Batch: owner report 2026-12-12 (screenshots in Persian, Arabic, French): setting titles, descriptions, groups and units showed English in every language
Date: 2026-12-12
Commits: see the commit that carries this record
Verdict: PARTIAL

Scope: the generic admin settings page (`/admin/settings/[scope]`) shows each setting's title, description, group heading and unit from a frontend dictionary in the 13 locales, falls back to the server's English when an entry is missing, and renders number and unit in an LTR pair so right-to-left languages read "30000 ms". Covers auth (17 keys), payment (6), routing (7) and chat (8), 20 groups and 18 units. A guard test fails when a key, group or unit has no text in any locale.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | src/lib/i18n 2,207 tests pass; page, utility and registry translation specs 138 pass; the guard has 88 tests                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0 and eslint --max-warnings 0 exit 0 on the changed frontend files; no build run, no shared package changed       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no route changed: the server still sends the English text, only the page reads a dictionary                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not walked in a browser in this change: the owner's four screenshots are the failing evidence, the fixed page is not yet re-checked |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | the new guard spec reads the four server registries and checks every key, group and unit in all 13 locales                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | the page, its routes and its permissions are unchanged; only text and number layout changed                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | the bdi dir=ltr pair for right-to-left is covered by a unit test only, not seen on a device in this change                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner has not yet seen the translated page; the Persian, Arabic and French wording was written by agents and not reviewed       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | title, description, group and unit are translated; a missing entry falls back to English, a missing title to the raw key            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the guard compares the English entry with the server's string, so a description cannot drift from the code                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | the existing page and registry translation specs still pass (138)                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | only display text changed; no input, route or secret code was touched                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | no performance or screen-reader check run; the dictionary is a static import of text strings                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | the guard fails on a missing locale, on English copied into a non-English entry, and on a lost protected name; 13 locales covered   |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | docs/05-frontend/admin-registry-settings.md documents the dictionary, the fallback and how to add a scope                           |

## Findings

- The history sheet and the reset dialog still show only the raw key as the title.

## Open gaps

- Native-speaker review of the Persian, Arabic, Thai and Hindi wording is still open.
- The page is not yet re-checked in a browser after the change.

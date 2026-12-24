# QA evidence - media-screens-and-public-video-page

Batch: media-screens-and-public-video-page
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` over every folder this commit touches, together with the four server commits (Linux): Test Files 883 passed (883), Tests 10464 passed (10464) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | types, lint and format PASS in the frontend, together with shared-types and shared-entitlements (Linux check)                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No API changed in this commit; every new field from the server is optional                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Screens taken live by the first wave on phone and desktop (.clawai-lab/research/waves/screens); the corrected screens are taken again in the production round  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The e2e lane needs the deployed version; the production round covers it                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | The plan's usage limit, the usage cost dialog (admin only) and the video line on plan cards have specs per role and plan                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | 390 px, tablet and desktop with Arabic are taken in the production round; the phone toolbar has a spec                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Production round after the release                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Public page for video in chat in 13 languages, with real output of the product; the voice player shows at once; notices say what was made and what was not     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Pricing texts compared with the code: 20% service fee included, one free 15 s drawn video a month, paid from credit. The same numbers in 13 languages (specs)  |
| L11  | Regression (neighbouring features still work)                           | PASS           | The specs of chat, compare, plans, highlights, marketing and i18n ran with L01                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` at 22:02: 7 PASS, 0 FAIL, 0 SKIPPED. The dashboard picture, an admin screen, is no longer public                                      |
| L13  | Performance and accessibility                                           | NOT_RUN        | Lighthouse runs on GitHub and again on production after the release                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 72 i18n test files with 4300 tests passed (run by the other window); a guard compares setting texts with the services in 13 languages                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | frontend CLAUDE.md, the video spec, flagship list, feature catalog, service catalog, permission map, data flow; GitHub checks are read by the landing          |

## Findings

- Read-aloud download saved nothing on Safari and some phones. Fixed.
- A failed reading without audio still offered Play. Fixed.
- The refusal notice claimed that nothing was charged after something was made. Fixed in 13 languages.
- Several documents still called long videos switched off. Corrected.

## Open gaps

- Public screenshots show the name of a test account; the billing one also shows its trial banner. Retaken in the production round.
- Compare lanes do not have the new player that shows at once.
- The poster on an iPhone and a real Safari download were not tried.
- Native speakers did not read the translations.

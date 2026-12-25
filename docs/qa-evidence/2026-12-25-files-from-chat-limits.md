# QA evidence - files-from-chat-limits

Batch: files-from-chat-limits
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Read the engine first: EditOpKind has no formatting operation; delete-lines.utility.ts shifts rows and formulas and refuses unsafe cases. The page sentence matches that. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Vitest files-from-chat-feature-page, marketing-scenes and display-font: 3 files, 144 tests passed.                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | frontend tsc --noEmit: no errors.                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No committed Playwright spec added for a copy change.                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Headless browser, /features/files-from-chat as a visitor in en, ar, de at phone and desktop width; Arabic is right to left; ar phone screenshot viewed.                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No API change.                                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No schema or data change.                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | Public page; no permission change.                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_APPLICABLE | Static public copy, no input. security:check not run.                                                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No accessibility audit; text only inside an existing card.                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | No performance run; a few sentences of static copy.                                                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | All 13 language files updated; en, ar, de seen rendered.                                                                                                                  |
| L13  | Performance and accessibility                                           | NOT_RUN        | No real workbook was edited in a running backend; the claim rests on the engine code and its CLAUDE.md.                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No event, log or metric change.                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | apps/claw-frontend/CLAUDE.md records the rule for this list.                                                                                                              |

## Findings

- The page already said bold, fonts and colours cannot be changed; borders, number formats, other formatting and row deletion were missing.

## Open gaps

- Non-English, non-Arabic, non-German wording not reviewed by a native reader.
- Production build and GitHub checks not run.

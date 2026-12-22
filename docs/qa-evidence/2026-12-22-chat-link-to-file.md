# QA evidence - chat-link-to-file

Batch: chat-link-to-file
Date: 2026-12-22
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | Changed workspaces, last run: chat 8321 passed, 9 skipped; file 2447 passed, 7 skipped; file-generation 276; shared-utilities 1476; earlier frontend run of changed files 141   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | typecheck (including frontend), lint on changed files, prettier and tunables:check clean; build not run locally (CI)                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No running stack with this code and no live planner model; to be run on production after deploy                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | The dev stack serves the main checkout; to be run on production after deploy                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No browser spec exists for this flow                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | FILES_USE permission and owner checks are unit-tested only; no live run per plan tier                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Needs the running UI                                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs production; the owner request (give me this image as png) is covered by unit tests only                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | Behaviour with a real model in any language is unproven                                                                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | File allowance reserved and released on failure; handed-back audio, video and archives start no transcription or extraction, so no new credit charge (unit tests)               |
| L11  | Regression (neighbouring features still work)                           | PASS    | Full test runs of chat, file, file-generation and shared-utilities above                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Two independent review rounds, every finding fixed with a test that failed first (no third round); upload entry point guard 72 passed; security:check 7 PASS, 0 FAIL, 0 SKIPPED |
| L13  | Performance and accessibility                                           | NOT_RUN | Accessibility not checked. Hostile inputs measured locally: 25 MB CSV 37 ms and 32 MB, 100000-row far-column workbook 0.8 s and 85 MB, 40 nested pages at once 113 MB           |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | New replies and errors in 13 locales; locale tests passed; RTL not viewed                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | ADR-315, CLAUDE.md files and the file service guide updated; GitHub gates are read after the push                                                                               |

## Findings

- Review 1: nested-div page froze file-service; tables converted into one cell or a wall of text; image-only PDF gave a
  junk file; eight smaller defects. All fixed.
- Review 2: far-column workbook and wide CSV exhausted memory; page-reader limit did not hold; long image-only PDF gave a
  junk file. All fixed.
- Still open: the renderer itself has no table limit for model-written tables; no audio or video conversion; document
  conversions keep text and tables only.

## Open gaps

- L03, L04, L06, L07, L08, L09, L15: run on production with the QA account and made-up files right after deploy (lead).
- L05: no spec for this flow.
- L13: accessibility unchecked.

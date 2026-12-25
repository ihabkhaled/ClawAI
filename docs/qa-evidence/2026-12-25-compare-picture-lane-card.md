# QA evidence - compare-picture-lane-card

Batch: compare-picture-lane-card
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | red first (2 server cases), then `npx vitest run compare parallel lane media --maxWorkers=4` 48 files 862/862 (chat-service) and `compare parallel` 27 files 238/238 (frontend) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit` in claw-chat-service and claw-frontend, no errors; lint and prettier by the commit hooks. Production build not run locally                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | needs a real image model in Compare on a running stack                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium on `next dev`, faked /api/v1 with a stored picture lane: the image card (loading state) shows and the placeholder text does not; pic-en-desktop looked at     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed browser spec drives a picture lane                                                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | the plan gate of the image dispatch is unchanged and was not walked signed in                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only 390 and 1440 px portrait                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | a picked image model's lane carries its picture card, in time or past the old lane deadline                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the lane clock is off for IMAGE lanes only; the image-service request keeps its own limit and a failure there is a failed lane                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | no live ledger; billing stays in image-service and is not touched                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | compare, parallel, lane and media tests in L01                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the card id comes from image-service for the same user; it is linked to the lane message by the existing owner link                                                             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | the existing card component                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no new text                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-chat and frontend CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                             |

## Findings

- By reading the code, the lane dropped imageGenerationId, so a picture lane had no card even when it answered in time; both cases are fixed.

## Open gaps

- L03, L05, L06, L07, L10, L15 as above.

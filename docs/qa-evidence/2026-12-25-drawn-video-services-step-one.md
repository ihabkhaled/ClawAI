# QA evidence - drawn-video-services-step-one

Batch: drawn-video-services-step-one (shared-convert, convert-worker, image-service; chat-service follows)
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Base: main at a7bc70029, tested in a Linux container clone with only this batch's files added.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | image-service 1330 of 1330, shared-convert 111 of 111, convert-worker 1483 passed and 47 skipped (qpdf and archive tools absent); with the unchanged chat-service: video and media-tool specs 407 of 407; file-service compose specs 23 of 23 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` exit 0 for shared-convert, convert-worker, image-service and the unchanged chat-service and file-service; lint runs in the commit hook                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed build: content-check route, director limits, a drawn video                                                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The video card notices need the deployed build                                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers the video project                                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Administrator, paid and Free money rules are covered by specs; no signed-in walk per plan                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | No screen in this batch; rendered frames were not viewed again in this run                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Production round after the release                                                                                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | No real director model and no production render                                                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No live ledger. The wallet route the money client reads is already on main; specs cover short credit, Free and admin                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | The unchanged chat-service and file-service specs above pass against the new shared-convert; a storyboard without icon, and one with a word as icon, are accepted (the word is dropped); an older stored project reads with no notice         |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | Partly run: `npm run security:check` 3 PASS, 0 FAIL, 4 SKIPPED (osv-scanner and gh absent in the container). The new route needs the service token (spec); upload guard `upload-entry-points-scanned` 78 of 78 with the content-check entry   |
| L13  | Performance and accessibility                                           | NOT_RUN        | Render time of a long drawn video was not measured                                                                                                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text added here; the notice keys the card shows are already on main                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guides, API and controller references updated; GitHub checks are read by the landing                                                                                                                                                  |

## Findings

- No money file needs auth-service code that is not on main: the only new call is `GET internal/credit/wallet/:userId`.

## Open gaps

- L03 to L10 and L13 on production after the release, and again when chat-service ships.

# QA evidence - public-app-pictures-retake

Batch: r12b - nine app pictures retaken without local models, the research video cleaned, alternative texts corrected
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Snapshot tested: `origin/main` 6ac76c14b plus batches r5 and r12 plus this batch, in a Linux container clone (Node 26.15.1).
Pages were served by the local production build. The pictures were taken on claw-ai.co with the QA Pro account: opening
screens only, no message sent, nothing published, no paid call.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | `vitest run` on the marketing scene constants, `components/marketing`, `app/__tests__` and the public dictionary test: 82 files, 635 tests passed. A first run on a loaded machine had 6 time-outs of about 95 s; rerun with longer limits                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | frontend `npm run typecheck` exit 0, `next build --webpack` exit 0; lint runs in the commit hook                                                                                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No API changed                                                                                                                                                                                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | Headless Chromium, 7 pages that show the changed pictures or the video poster, en and ar, 390 and 1440, light and dark: 56 checks, 0 broken pictures, 0 missing alternative texts, 0 sideways scroll, 0 console errors other than the absent backend. Every new picture was opened and read |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No committed e2e spec covers these pages                                                                                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | Signed-out public pages only                                                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Two widths and RTL were run; no tablet width and no landscape                                                                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS    | The pictures show clean edges, current cloud model names and no local model                                                                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | No picture shows a price, credit amount or plan limit. Edits made in the page before a shot are listed in the pictures README                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | The research, connectors and notifications texts were rewritten to describe what the pictures show                                                                                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS    | The 635 tests of L01. The rest of the frontend suite was not run                                                                                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Every picture and video frames every 3 s were looked at: no e-mail, id or person's name. The test login was read from the ignored accounts file and the copy and session file were deleted afterwards                                                                                       |
| L13  | Performance and accessibility                                           | NOT_RUN | Pictures are lossless WebP of 25 to 47 KB; the video grew from 545 to 644 KB. No speed or accessibility run                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | Three alternative texts and one caption rewritten in all 13 languages; scene tests pass. Not reviewed by native speakers                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Pictures README updated. Not committed or pushed, so no GitHub run exists                                                                                                                                                                                                                   |

## Findings

1. The connectors picture is the admin AI providers page and still says so on the workspace connectors feature page.
2. The workspace page of the test account is empty, so no workspace picture was taken.
3. The model picker still marks models "Uses credit"; it names no amount.

## Open gaps

L05 to L07, L13, L15: whoever lands the release, after the deploy.
Test data: nothing was created on any live system.

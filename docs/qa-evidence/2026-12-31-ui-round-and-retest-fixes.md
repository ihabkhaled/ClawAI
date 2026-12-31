# QA evidence - ui-round-and-retest-fixes

Batch: ui-round-and-retest-fixes
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

Local stack only (claw.local), headless Chromium, AI and search mocked. No production or paid call. The retest ran before the last round of fixes; what that round did not get live is listed under Open gaps.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | vitest per touched workspace: frontend 20604, chat 16534 (16 skipped), auth 6311 (434 skipped), research 5607 (158 skipped), routing 6858, file 3055 (14 skipped), threads 1522, file-generation 997 (4 skipped); 0 failed. Database specs are among the skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | L02-PENDING                                                                                                                                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | retest: foreign file id 404 ATTACHMENT_NOT_FOUND, tokens 401 after logout, deleted chat's share 404 with row REVOKED, plan null quota 400; the mock provider log showed the picked effort high arriving                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | nine-area retest at 1280x900 and 390x844 with screenshots, the bottom bar report, and a headless check of the install card, tour offer, phone tabs and focused tab fixes                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS    | apps/claw-frontend/tests/e2e/mobile-menu.spec.ts: 19 of 19 passed                                                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | bottom bar as admin, Pro, Starter, Free and a custom role; billing as Starter and Free; share routes 404 for another user. No super admin account was used                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS    | bottom bar at 16 sizes from 360x740 to 1180x820, both orientations, English and Arabic, light and dark                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS    | retest walked each fixed item as the user; its 10 bugs were then fixed with a failing test first                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | owner decisions on bought credit and on Deep research from chat checked in the billing retest, items 1 and 2                                                                                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | billing retest 21 pass, 1 skipped; read-only money review of formulas, quote handling and effort billing. The new full-price and refund rules for Deep research are not released                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS    | full suites of the eight touched workspaces green; chat send, stop, reload, upload and share smoke in the retest                                                                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | security:check 7 PASS, 0 FAIL, 0 SKIPPED; security review findings (formula read cost, trailing-dot host, publish and refresh races) fixed with tests; EICAR upload refused 422                                                                                  |
| L13  | Performance and accessibility                                           | NOT_RUN | no load run, no screen reader and no audit tool; only keyboard order, focus and 44px targets were checked on the bottom bar                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | language retest 14 of 14 listed items; frontend i18n tests green over the 13 locales; Arabic RTL checked                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs, change record and knowledge files are updated; GitHub checks can only be read after the push                                                                                                                                                               |

## Findings

- Retest: 10 bugs (2 medium, 8 low): install card and tour offer over the message box, credit form wiped on a refused adjustment, long role badge, a phone tab breaking a word, a one-value range message, a squeezed Russian heading, raw values on sync health, Japanese menu fragments, pictures stuck while OCR cannot start. All fixed.
- Bottom bar: a focused tab was clipped and the Coding Agent tab left the app. Both fixed.
- Security review: 1 high, 1 medium fixed; the two races fixed with unit mocks only.
- Found at integration: the citation rule and grounding reminder were not counted against the model's window; now counted.

## Open gaps

- L13: a load and accessibility run, next test round (lead).
- L15: GitHub checks, read right after the push (lead).
- Not seen live: the OCR, credit form, range message, sync health and Japanese fixes; generated spreadsheets and exports; published Threads; image, memory and context pack services; the coding agent (ships from its own repository).
- Needs a real provider or several replicas: report length and link prompts, paid research jobs, payments, two sends across replicas.
- Not run against a database: the new chat migration on production-like data (applied on the local stack only) and the database specs.
- Left as known: a publish and delete at the same moment has no lock; a revoked share keeps its text; a blocked site can still be contacted while a picture is fetched.

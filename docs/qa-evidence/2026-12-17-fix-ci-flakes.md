# QA evidence - fix-ci-flakes

Batch: fix-ci-flakes
Date: 2026-12-17
Commits: the single commit of slice/fix-ci-flakes
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `scan-stream.spec.ts`: 44 passed. Sign-up page folder plus the new `use-security-settings-form.test.tsx`: 6 files, 99 passed, three runs in a row. The new test fails on the old hook (`expected [ '', 'site-one' ] to deeply equal [ 'site-one' ]`). |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in claw-file-service and claw-frontend; lint and format run in the commit hook in Linux. No build: no shared package, config or Dockerfile changed.                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No route changed: the file-service change is a test only.                                                                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Changed one hook of the admin sign-up protection page (when its fields are filled). Covered by the rendered page tests; not opened in a browser.                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | Changed one admin form hook, a test and process docs; no e2e spec covers this admin page.                                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan check changed; the page's read-only test still passes.                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No markup or style changed.                                                                                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Page test: the stored site key is in its field as soon as the page shows its fields; secret boxes stay empty.                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Both tests that turned main red on 2026-12-17 are fixed at their cause. Typing is kept between refetches and replaced after one, as before.                                                                                                           |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy.                                                                                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | All tests of the admin security pages pass; the streaming scan's other 43 tests pass unchanged.                                                                                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The scan route is unchanged and its streaming proof is stricter: bytes in flight stay under 32 MB for an 800 MB body. The page still never shows a stored secret.                                                                                     |
| L13  | Performance and accessibility                                           | PASS           | One painted frame with empty fields is gone; memory of a streamed scan is proven by bytes in flight, not by garbage collector timing.                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rules/77, rules/00, rules/23, rules/README, CLAUDE.md, ADR-294 and the CI pipeline page describe the push straight to main. GitHub checks are read after the push.                                                                                    |

## Findings

- CI run 50050225894 (frontend 4/4): the sign-up form filled its fields in an effect, so one frame showed them empty. A slow machine read that frame.
- CI run 50040645389 (file): the memory test limited process growth to 160 MB; GitHub measured 175 MB of garbage not collected yet. The file itself was never held.

## Open gaps

- The admin page was not opened in a browser.

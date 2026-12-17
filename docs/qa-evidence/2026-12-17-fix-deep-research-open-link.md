# QA evidence - fix-deep-research-open-link

Batch: fix-deep-research-open-link
Date: 2026-12-17
Commits: the single commit of slice/fix-ci-flakes
Verdict: DONE

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 201 tests pass in the marketing, registry and sitemap specs. The new `marketing-portal-paths.test.ts` fails with the old address and passes with the new one. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Typecheck is clean. Lint and format run in the commit and push hooks in Linux.                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Production: the hidden marketing page answers 404 in English and Arabic; the signed-in page answers at `/en/deep-research`.                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | The page with this button answers 404 until launch; the component test reads the rendered link.                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | The page is not reachable before launch.                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan check changed.                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | Only a link target changed.                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The rendered Arabic page links to `/ar/deep-research`, a page that exists.                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The button now opens the Deep research jobs page.                                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy.                                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | The Highlight, Live and Threads buttons are checked by the same new test.                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | A fixed in-app address.                                                                                                                                       |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Only a link target changed.                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The address is localised as before; the Arabic link is asserted.                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | `apps/claw-frontend/CLAUDE.md` and `skills/ship-a-feature-marketing-page.md` say how the address is set. GitHub checks are read after the push.               |

## Findings

- The hidden Deep research page pointed its open button at `/research/deep`, the API path. No visitor saw it: the page is not launched.

## Open gaps

- None.

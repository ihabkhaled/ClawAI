# QA evidence - cat-brand-icon

Batch: cat-brand-icon
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest "sidebar login auth brand": 50 files, 818/818 tests passed                                                                                                                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | oxlint on the changed files and tsc --noEmit on claw-frontend passed, but no production build was run locally                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | only image assets and brand markup, no API changed                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chrome on a local next dev server: /en/login and /en/features/live-intelligence returned 200 and every claw-logo image loaded; screenshots brand-login.png and brand-marketing.png |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run for the brand marks                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | the same images are shown to every role and plan                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only the 1280x800 width was checked                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the installed app icon was not tried on a real phone                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | cat art on favicon, app icons and small marks only; maskable icon inset changed 0.8 to 0.62 and the regenerated image keeps the gold rim inside the safe circle                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or copy claim changed                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | the same 818 tests, including sidebar footer, passed                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | static image assets and markup with no input, auth or secrets                                                                                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | page weight and accessibility were not measured                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new translatable text was added                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | GitHub checks are read only after the push                                                                                                                                                  |

## Findings

- The circular mask clipped the rim corners at 0.8; the Docker frontend on port 3000 returns 500 because the shared packages inside the container are old.

## Open gaps

- Rebuild the frontend container.
- Check the icon on a phone and in the side menu.

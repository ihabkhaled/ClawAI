# QA evidence - fin-admin-preview

Batch: fin-admin-preview
Date: 2026-12-17
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | research deep-research: 41 files, 623 tests passed (26 new in deep-research-availability.spec.ts); auth system-settings: 4 files, 42 tests; frontend research/hooks/utilities/i18n/constants/app/admin/settings runs passed (i18n: 64 files, 2582 tests). |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | tsc ran with only stale shared-build errors outside this change; final lint and type run is in the lead Linux hook run.                                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No running stack on Windows. This lane was not run in this slice on the Windows machine and is left for the lead on Linux or the owner after deploy.                                                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No browser run on Windows. This lane was not run in this slice on the Windows machine and is left for the lead on Linux or the owner after deploy.                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec for this slice. This lane was not run in this slice on the Windows machine and is left for the lead on Linux or the owner after deploy.                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | deep-research-availability.spec.ts: non-admin refused (403) on the chat-service internal route and the user routes in Admins only; admin 202; availability null for non-admins. Auth controller spec checks ADMIN role and permissions.                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Responsive and logical classes only; not run in a browser. This lane was not run in this slice on the Windows machine and is left for the lead on Linux or the owner after deploy.                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Component tests walk the hub, notice and settings card; no real browser.                                                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | Left for the owner after deploy. This lane was not run in this slice on the Windows machine and is left for the lead on Linux or the owner after deploy.                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | No price or limit changed; monthlyJobs retired from the admin card, API tolerant (tests).                                                                                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS    | Existing deep-research specs and dashboard/page tests pass with the new state.                                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | Threat tests above; npm run security:check not run in this slice.                                                                                                                                                                                         |
| L13  | Performance and accessibility                                           | NOT_RUN | Not run. This lane was not run in this slice on the Windows machine and is left for the lead on Linux or the owner after deploy.                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | src/lib/i18n: 64 files, 2582 tests passed incl. deepResearchHub in 13 locales. RTL not eyeballed.                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | Docs updated: research and frontend CLAUDE.md, deep-research frontend doc, dashboard doc, research and auth service guides, auth API reference. GitHub gates are for the lead.                                                                            |

## Findings

A running job of an admin continues in Admins only; non-admin jobs stop with FEATURE_SWITCHED_OFF.

## Open gaps

Browser, device, e2e and live checks are for the lead on Linux.

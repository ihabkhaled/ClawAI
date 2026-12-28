# QA evidence - watchdog-attack-result

Batch: watchdog-attack-result
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | npx vitest run src/components/admin/watchdog in apps/claw-frontend: 18 files, 400 tests passed (after the security review fix)                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | oxlint --max-warnings=0 on the changed frontend files: no findings; tsc --noEmit shows no watchdog error (4 errors elsewhere come from stale local shared builds); no local next build |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API, route or stored data changed; the result is derived in the frontend from fields already returned                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the dashboard was not opened in a browser; check claw-ai.co as admin after the release                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec covers the watchdog badges and none was added                                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | admin-only pages, and no guard, role or plan check changed                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | badges wrap in a flex row but no width or RTL screenshot was taken                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner has not yet walked the dashboard with the new badges                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every badge caller passes kind (6 components) and tests cover success kind, failed, cannot prove and no badge                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | the whole watchdog component folder passed: 400 tests                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | display only; labels and reasons are fixed translation keys, no user text rendered as markup, no new request or secret                                                                 |
| L13  | Performance and accessibility                                           | NOT_RUN        | no performance or screen reader pass; the reason is a title attribute, which keyboard users cannot reach                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | result and resultReason added for all 13 locales in watchdog-attack-translations.ts; typecheck accepts the locale record                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated (ADR-278, glossary, runbook, change record); GitHub checks are read after the push                                                                                        |

## Findings

- Lead review: a second component and an inline type sat in a TSX file; moved out. Two comments said the opposite of the code; fixed.
- The agent's badge test had a wrong expectation it never saw, because its command hung; fixed.
- Commit security review: a success without an outcome was hidden in the alert detail, and the on-call card dropped the kind. Both fixed, with tests.
- Written by the ClawAI coding agent in small slices; translations and review fixes by the lead.

## Open gaps

- L04, L08: owner or lead on claw-ai.co after the release.
- L05, L07, L13: not planned in this slice.
- L15: lead reads the GitHub checks after the push.

# QA evidence - direct-research-follows-chat-rules

Batch: direct-research-follows-chat-rules
Date: 2026-12-25
Commits: the commit that adds this record (fix(research): apply chat's rules to direct search and fetch)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | claw-research-service full vitest: 348 files and 4796 tests passed, 3 files and 42 tests skipped (opt-in). The new specs failed first.                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc 0 errors and oxlint 0 errors in a Linux copy; prettier clean. Build is run by the commit hooks.                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack.                                                                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No running stack; no screen changes.                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | research-routes-plan-gate spec over the real routes.                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Specs: ended or unused trial refused, admins pass as in chat, a user at the money limit is refused before the vendor call, saved results stay readable. |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change.                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed services.                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Allowance, then money limit, then the vendor call; fee reported once.                                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Cost is sent only when a price is known; refusals carry no amount.                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full research suite passes.                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The user id comes from the token only; the report is keyed per request; logs carry ids only.                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load measurement. One extra auth call per direct request.                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user-facing text; existing messages are reused.                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guide and service CLAUDE.md updated. GitHub gates are read after the push.                                                                      |

## Findings

- Chat web search uses these two public routes with the user's token, so a plain refusal of a plan would have broken it; the allowance rules are chat's.

## Open gaps

- L03, L04, L08: after deployment.
- L13: not measured.
- L15: after the push.

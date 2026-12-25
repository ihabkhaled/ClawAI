# QA evidence - memory-text-origin-type

Batch: the shared type says where a retrieved memory's text came from
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Snapshot tested: Linux clone of origin/main 513bd2372 plus this change.

| Lane | What                                                                    | Status  | Evidence or reason                                                                    |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | New spec failed first (no export), then the package tests pass                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | Package typecheck, lint and build exit 0                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | A type and an enum; no API changes                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No screen changes                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No flow changes                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | No permission or route changes                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | No screen changes                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Nothing a user can see yet                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | The three additions the chat side asked for, nothing else                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | No money or limit involved                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS    | Additions only; the new field is optional, so no existing caller changes              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | No input, secret or access path added; unknown is kept apart from the user's own text |
| L13  | Performance and accessibility                                           | NOT_RUN | No runtime work added                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_RUN | No user-facing text                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | README updated; nothing pushed, so no GitHub run yet                                  |

## Findings

1. Nothing reads or fills the field yet; memory-service and chat-service do that in their own batches.

## Open gaps

L15: whoever lands the release. Test data: none.

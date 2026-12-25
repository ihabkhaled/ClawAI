# QA evidence - aws-knowledge-read-tool-names

Batch: aws-knowledge-read-tool-names
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

The AWS Knowledge seed listed its five read tools without the `aws___` prefix the server answers with, so none matched and
every documentation search asked for permission.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New case failed first (1 failed, 19 passed); after: admin-curation, runtime, platform-connections 36 files, 704 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit plugin-service: no output; oxlint --type-aware and prettier on the changed files: clean. Build not run    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | tools/list on the public endpoint: five `aws___` names, each marked read-only and not destructive                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no e2e spec covers vendor tool names                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission role or plan gate changed                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the release and the entry published again                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | all other no-sign-in seeds compared with their live tool lists: no changing tool is marked READ                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or user-facing claim changed                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | the three module groups in L01                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED                                                                      |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | the change is five strings in a data list, no run-time work added                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | plugin guide and go-live runbook updated; GitHub gates are read by the lead after the push                             |

## Open gaps

- L08, L15: lead, after the release.

# QA evidence - empty-answer-app-language

Batch: empty-answer-app-language
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | message-bubble specs and the i18n guards                                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | lint and typecheck by the commit hook                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No route changed                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No running stack here                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec makes an empty answer                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | Same for every plan                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Only one sentence grew; not opened in a browser                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | An answer with no text is told in the app language, with the advice to regenerate |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money or limit                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | Older messages with empty content show the same sentence                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Reads one boolean from stored metadata                                            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No load change                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 13 files in apps/claw-frontend/src/lib/i18n/locales updated                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | GitHub checks are read after the push                                             |

## Findings

An answer with no text was saved and shown as an English sentence in every app language.

## Open gaps

L04, L08: after the deployment. Shared pages, exports and the copy button still carry the stored English text.

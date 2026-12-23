# QA evidence - agent-finished-report

Batch: agent-finished-report
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

A coding-agent run on Claude Sonnet 5.5 wrote the requested file, then failed: its closing report offered a next step and was
read as work announced but never done.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Runtime V2 and hollow-completion specs: 26 files, 374 passed. New cases: finished report with an offer, report naming a limit, offer versus announcement, honest failure text                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean in claw-chat-service; oxlint --max-warnings=0 on the changed files; the full lint and build run in the Linux commit hook                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The failure was reproduced on the live site before the fix (request 1 of 3, exit 1, file written). The same three requests are repeated after the deployment                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; only the stored failure text of a run differs                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec drives a paid multi-step agent run; the loop is driven in the unit specs with a fake provider                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan check changed                                                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The live chain of a request and its follow-ups is repeated after the deployment                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided and tested: an offer is an answer; an announcement after a report is still corrected; a first reply with no tool is judged as before                                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A finished report no longer pays for up to three extra model calls; the test asserts zero extra calls. No price or limit changed                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | Every earlier announcement, hollow-completion and capability case passes unchanged                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No route or input changed. Two older patterns were rewritten without optional groups and matched the same text on 1.7 million generated strings. The new expressions have no nested quantifier and read sentences of a bounded reply |
| L13  | Performance and accessibility                                           | PASS           | Constant extra work per final reply; fewer model calls in the fixed case                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user interface text changed; the run failure text stays English like its neighbours                                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | chat service guide, chat-service CLAUDE.md, ADR-153 amendment (caching switched on). GitHub checks are read by the landing script                                                                                                    |

## Open gaps

- L03, L05, L08 (NOT_RUN): closed on the live site after the deployment.
- The detector reads English only; a report or announcement in another language is stored as the answer, as before.

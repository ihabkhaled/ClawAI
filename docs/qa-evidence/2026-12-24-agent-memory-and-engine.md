# QA evidence - agent-memory-and-engine

Batch: agent-memory-and-engine
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Two faults that stopped the coding agent. Models reached through a gateway were cut to a small default memory. And one new key in the
protocol answer sent every installed extension back to the old chat engine.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy of main 74d454a46 plus this change, vitest related: agent-service 540 passed in 51 files; chat-service 8,551 passed and 9 skipped in 277 files on 2df124782c, and the 7 new window tests again on this tree |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck exit 0 in agent-service and chat-service; type-aware oxlint 0 warnings on the changed files. The build is left to CI                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Before: the live answer of GET agent/runtime/protocol carried startFields. After the deploy it is read again, and the chat log must stop cutting this model at 23,973 tokens                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed end-to-end spec signs an installed extension in to a real server. The extension repository has a unit test with the exact server answer                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | The protocol route keeps its sign-in guard (controller spec). No role or plan check changed                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The same failed agent task is given again after the deploy, on the same cheap model with a spending cap                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner, 2026-12-24: fix what stops our agent and give the same task again. Decided cases: routing knows, routing has no row, routing row without a number, routing down, connector silent, connector down               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit changed. One call on a gateway model may now carry up to 96,000 input tokens instead of about 24,000, so a single call can cost up to four times more input                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | A known routing window still wins and asks nothing else. The default protocol answer has exactly its keys from before v1.332.9                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The new query value is compared with one constant; anything else, arrays and objects included, gets the default answer (5 cases). Service-to-service calls are unchanged                                               |
| L13  | Performance and accessibility                                           | PASS           | The window comes from the snapshot chat-service already caches for a minute, so there is no new request per turn                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text shown to a user changed                                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Agent guide, chat context-window guide, ADR-086 addendum, memory/known-pitfalls.md. GitHub is read after the push                                                                                                      |

## Findings

- Production, read only: every call of the failed run was cut at 23,973 tokens. The connector catalog knows a window for all 638 OpenRouter
  models; routing-service has no OpenRouter row at all.
- The protocol key was released in v1.332.9 the same day. Extensions up to 1.151 are affected until this is live; nobody has to update.

## Known limits

- 711 models of custom vendors have no window in either catalog and keep the default.

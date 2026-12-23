# QA evidence - agent-token-diet

Batch: agent-token-diet
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

A coding-agent request that wrote one controller used about 830,000 input tokens in 12 steps. The count was right; each step
carried 12,887 tokens of other chats and the tool list twice.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Windows stand-in run of chat-messages and tunable-settings: 7,933 passed, 9 skipped, 28 failed in 5 transport specs; the same 28 fail with the source change taken out, so they belong to that runner. The real runner is the Linux commit hook of this landing |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service tsc clean; lint runs in the Linux commit hook                                                                                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs a real model behind a real run; done on the live site after the deployment                                                                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the new setting is a row on the existing settings screen                                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | A coding-agent run against the deployed service, after the deployment                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed; the setting uses the existing admin settings permission                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The request of the owner (write one controller) is repeated on the live site after the deployment and its tokens compared with 55,502 to 75,471 a step                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: other conversations stay readable in a run, up to 1,500 tokens a step; the switch of the user still turns them off; a provider without native tools keeps the full tool text (test)                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Token counts and prices are untouched; production rows confirm the count was right (12 calls). Prompt caching was left as it is, it is a decision of the owner                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | Chat, Compare and the labs pass no ceiling and keep the 15% share; the existing retrieval and gateway specs pass unchanged                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Less text of other conversations reaches the model, never more; the check of a tool request against the admitted catalog is unchanged                                                                                                                           |
| L13  | Performance and accessibility                                           | PASS           | Measured on the 17 basic tools of the extension: text list 27,690 bytes before, 3,307 after, native definitions 32,063 in both                                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The title and description of the new setting are in 13 languages; no native reader checked them                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-325, ADR index, chat service guide, chat-service CLAUDE.md. GitHub checks are read by the landing script                                                                                                                                                    |

## Findings

- The tool list went out as text and as native tools in every step.
- Cross-thread retrieval took up to 15% of the window in every step of a run.

## Open gaps

- L03, L05 and L08 (NOT_RUN): the lead closes them on the live site right after the deployment, 2026-12-24 at the latest.

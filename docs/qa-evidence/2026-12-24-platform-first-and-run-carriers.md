# QA evidence - agent-connections

Batch: agent-connections
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Two related chat changes. A request about a connected platform ("add this file to the repo and commit") goes to the platform
instead of the document maker. The coding agent's run start accepts the old chat engine's options (workspace context, research,
routing mode, intent, read-only), with read-only enforced on the server (ADR-328). The Connections page shows real category names.

Found in the live Jira test on 2026-12-24 and fixed here: "Try again" lost the platform tools, and searching Atlassian's tool
catalogue asked as if it changed something. `executeRead` still asks, because Atlassian does not promise it refuses changes.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service: 14,497 tests pass. A first run had 2 failures from a fake without the new read; the fake was completed and that file rerun alone, 4 of 4. Plugin and agent-service specs too |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean for chat-service; lint and build run in the commit and push hooks                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs a connected GitHub account, which exists only on the live site: run after the deploy with one short, capped request                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The only visible change is the category names; read on the live page after the deploy                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No browser spec covers a model choosing a platform; the file step has a harness spec instead                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, role or plan rule changed; the run start keeps its existing access checks                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The failing sentences (add, edit, delete a file in the test repository) are repeated live after the deploy                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A clear wish for a document still makes one; a user without the platform connected sees no change                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or quota changed; the new size limit is an admin setting with a seeded default                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | All 667 chat-service spec files ran, 42 file-turn ones among them; a start without the new fields is covered by its own spec                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Read-only is enforced by the server for each tool call, not trusted from the client; the workspace context is size-capped and strictly validated; every platform change still asks first   |
| L13  | Performance and accessibility                                           | PASS           | One extra read of the run's own message by id; no new model call                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Category names and the new setting's text exist in 13 languages, checked by the locale tests                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-328, chat and agent service guides, go-live runbook; GitHub checks are read by the landing                                                                                             |

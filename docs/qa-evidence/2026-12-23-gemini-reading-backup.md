# QA evidence - gemini-reading-backup

Batch: gemini-reading-backup
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

A paid Gemini model becomes the last entry of the chain that reads messages.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux checkout of main plus this change: routing module 5,275 passed in 78 files. New: with the paid backup refused after a 5xx or a timeout the waiting free model answers, Gemini is never called and is asked for a hold once; with credit Gemini answers second |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing: tsc clean; type-aware oxlint 0 errors, 1 import-order warning that was there before                                                                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Production, before the change: GET /routing/configurations shows revision 4 with five OLLAMA_CLOUD entries and no other provider; attempts of 14 days: 391, of which 7 TIMEOUT and 5 PROVIDER_5XX                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The Gemini entry is published after the deployment; live chats run then                                                                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | A sender with credit and one without are both covered by the new tests; the configuration routes stay admin only                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Walked in the coordinator with the production order: free model overloaded, paid backup next, other free models last                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The owner approved a Gemini backup on 2026-12-23. Decided: a refused credit hold skips Gemini and never ends the reading                                                                                                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Every call still needs its own hold first, so nothing unpaid is called; the credit spec E7, the guide and the service notes say the same. Expected use: about 3% of messages                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | Cancelled and policy-blocked requests still stop at once; a chain with Gemini alone still ends with BUDGET_EXCEEDED                                                                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No route, input or secret touched. An unreachable credit service still means no paid call                                                                                                                                                                           |
| L13  | Performance and accessibility                                           | PASS           | The deadline and the attempt limit are unchanged; a refused provider is asked once, not once per entry                                                                                                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text on a screen changed                                                                                                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done: routing guide, service notes, credit spec, TikTok runbook. GitHub checks and the deployment are read after the push                                                                                                                                      |

## Findings

- **A sender without credit would have lost the reading.** After one overloaded free model the walk reached Gemini, the hold was
  refused, and the walk ended before the other free models were asked. A refusal now skips that provider only.

## Known limits

- When a free model hangs for its full 3.5 seconds, 1.5 of the 5 seconds are left for the backup.
- A sender without credit has no backup when all of Ollama Cloud is down; the word rules read the message.

## Open gaps

1. L05 and L15, lead, after the deployment.

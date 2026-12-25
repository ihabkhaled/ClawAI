# QA evidence - sub-agent-inherits-the-app-hold

Batch: sub-agent-inherits-the-app-hold
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Red first: 6 failed, 11 passed in the two specs. After: every `runtime-v2*` spec of chat-service, 68 files, 788 passed (temporary config without the SWC binary, removed; 2 workers). |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` for chat-service: no errors. prettier and oxlint (type aware) on the changed files: clean.                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; no client sends the field yet                                                                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changes                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | needs the client line in the coding agent                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | the research plan check is unchanged and runs before this one                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changes                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no client sends the field yet                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a task naming no app is not searched while the parent question is about an app; an explicit Search and runs without the field are unchanged (specs)                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | only narrows: fewer paid searches, never more                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | the whole runtime-v2 and connected-app spec set, 788 passed                                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | a foreign or unknown parent thread is not read and holds the run (spec); the id is checked by the runtime id pattern; `npm run security:check` 7 PASS, 0 FAIL                         |
| L13  | Performance and accessibility                                           | PASS           | one thread read and one message read, only for an AUTO run that names a parent and is not already held                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text                                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-chat-runtime-v2-cases.md updated; GitHub checks are read by whoever lands it                                                                                            |

## Findings

A run with no app name in its text was researched under AUTO even when the run that started it was held. The server
half is in; the coding agent must send `parentThreadId` for it to apply to a sub-agent.

## Open gaps

- L03, L05, L08: after the coding agent sends the field (1.153).
- L15: the lead, when landing.

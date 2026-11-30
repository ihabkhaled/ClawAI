# QA evidence - gemini-blocked-reply

Batch: gemini-blocked-reply
Date: 2026-11-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | In apps/claw-chat-service with the CI environment: `npx vitest run --coverage`, 420 files and 5854 tests passed, coverage 88.71 statements, 83.54 branches, 90.44 functions, 89.22 lines. The new case failed first with `TypeError: Cannot read properties of undefined (reading 'content')` |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` for chat-service exit 0; `eslint --max-warnings 0` on the three changed files exit 0                                                                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The provider safety filter cannot be triggered on demand. The crash was taken from the local chat log of a real highlight job (`finishReason=content_filter: OTHER choiceCount=1`, then the TypeError on POST /api/v1/internal/chat/generate)                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No page, text or component changes                                                                                                                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `npm run test:runtime-v2:coverage`: 132 of 132, functions 100 percent                                                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, plan or route changes                                                                                                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No user interface changes                                                                                                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs a reply the provider blocks, which cannot be produced on demand                                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A blocked reply now takes the same path as a reply with no choices: a coded error that fallback chains and the highlight judges already handle, instead of a 500                                                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | The spec asserts the credit hold is released once and never finalized, which is what happened before through the crash path                                                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | The whole chat suite in L01, which includes the streaming, fallback and tool-call parsing specs                                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input, route or secret. The log line carries only the provider name and the finish reason, never reply text                                                                                                                                                                            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One added null check on a parsed reply; no user interface                                                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string or key changes; the error code already exists                                                                                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated in the chat CLAUDE.md and service guide. CI and GitHub gates are read after the push                                                                                                                                                                                             |

## Findings

- Gemini's safety filter answers with a choice that has no `message`. The shared buffered parser read
  `message.content` and crashed, so `POST /internal/chat/generate` answered 500 (two judge batches in each long
  highlight job). The same parser serves buffered web chat calls.

## Open gaps

- L03 and L08: a provider safety block cannot be produced on demand. Owner: lead, from the logs of the next real
  highlight job.
- L15: CI and GitHub gates after the push. Owner: lead.

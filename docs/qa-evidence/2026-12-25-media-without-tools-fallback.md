# QA evidence - media-without-tools-fallback

Batch: media-without-tools-fallback (chat-service: backup models without media tools, once per turn)
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Production evidence for the bug (v1.340.0, message cmy2uj9kv000801o9vjs1md0v): a Free video request fell
back from Gemini to an Ollama model, which answered that it had no video tool.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 640 of 640 (34 spec files: media, candidate chain, chat execution, answer review, turn charge)                |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service `tsc --noEmit` clean; `oxlint --type-aware` on the changed files: 0 warnings, 0 errors           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed build and a fallback onto a model without tools                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Same reason as L03                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec drives a fallback                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | The plan notice is a spec; Free video rules are image-service's and were not walked signed in                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed build                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Specs: backup makes picture and video, plan and credit refusals, ordinary question, re-run of each media kind |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No live ledger; specs show one make per turn per kind and no second voice-over                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | The same 635 specs include Stop, content refusal, budget, credit fallback and regenerate                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | No new route or input; the plan gate runs before anything is made; `security:check` is run by the landing     |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No screen; no extra model call                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | `media-not-made-note.constants.ts` and `media-made-note.constants.ts` hold all 13 locales, typed by locale    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-chat updated; GitHub checks are read by the landing                                             |

## Findings

- Rule 59: normal chat, retry and regenerate share the candidate chain (changed). Compare lanes do not fall back,
  and their final step already makes media directly. The agent engine (`runtime-v2`) is not changed: the direct
  make runs only on the chat surface.
- Review (before landing): an attached-app turn was caught, a mixed request lost its text, and a redelivered turn
  said "could not make it". All three fixed, with 4 specs red first.

## Open gaps

- A model that refuses the tools but answers without them (the loop's plain retry) can still say it has no tool.
- A picture or sound is not recovered after a service restart: it is not made again, and its card is not re-attached.

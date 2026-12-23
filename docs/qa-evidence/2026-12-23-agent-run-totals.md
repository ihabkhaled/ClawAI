# QA evidence - agent-run-totals

Batch: agent-run-totals
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

The web chat showed only the last step's input tokens on an agent answer (70,000) while the VS Code extension added every
step (700,000). The final answer of a Runtime V2 run now also carries the totals of the whole run, and the message details say
which number is the whole request and which is the last step.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Written first and seen failing (missing modules). chat-service stand-in runner: 3 new specs, 25 passed; with the other runtime-v2, redis and module specs, 47 files and 529 passed. Frontend: message, i18n and utility specs 80 files, 3,360 passed (new: 3 files, 20 tests with the old provenance specs) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean in claw-chat-service and claw-frontend; oxlint --max-warnings=0 clean on the changed frontend folders; chat-service oxlint clean on the new files; tunables:check OK (no new tunable constant). Full lint and build run in the Linux commit hook                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs a real multi-step agent run on the deployed service; the lead reads the stored message metadata (`runtimeV2.runTotals`) after the deployment                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Not opened in a browser here (no window on this PC). The component is covered by Testing Library tests in English and Arabic; a live screenshot is owed after the deployment                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec drives a multi-step agent run; the two Redis scripts were run against a real Redis 8 (a repeated field counts once)                                                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan check changed; the totals ride on the user's own message, read through the existing thread route                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | RTL checked only in jsdom (Arabic digits and Arabic text, no English left); no real width or orientation run. The rows use the same two-column grid as the other details                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The owner's request (one agent task, compare the web details with the extension) is repeated on the live site after the deployment                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: a one-step run adds nothing (test); an old message shows the two plain rows (test); the existing number stays as it is and is only relabelled "last step"; the estimated cost row still uses the last step's counts (open, see gaps)                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Counts only (steps, input, output, cached input); no provider, model, rate or cost in the metadata (strict schema, test). Billing and token deduction untouched                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | The seven existing runtime-v2 loop specs, the store specs and the old message-provenance and wording specs pass unchanged; `input_tokens` on the message is unchanged                                                                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` in this worktree: 7 PASS, 0 FAIL, exit 0. By reading: the hash is under the run id and is read only by the loop with the run binding; stored values are validated as clean counts before they are summed; no secret, prompt or cost is written                                     |
| L13  | Performance and accessibility                                           | NOT_RUN        | One Redis write per paid model call and one read at the end; not timed. Contrast and screen reader not checked (the rows reuse the existing label and value classes)                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Six keys in all 13 locale files, each different from the English text (test walks every locale); the Arabic test passes the English-word check; no native reader checked the wording                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | chat service guide, chat-service CLAUDE.md, frontend CLAUDE.md. GitHub checks are read by the landing script                                                                                                                                                                                                |

## Findings

- The web chat read the last step only; the extension summed the steps. Both now have the sum available from the stored answer.
- A result delivered twice never reaches the loop (`submitResult` skips a replay), but the step records are keyed by the turn and
  the call's place in it anyway, so a re-run writes the same fields.

## Open gaps

- L03, L04, L05, L07, L08, L13 (NOT_RUN): the lead closes them on the live site after the deployment.
- The "Estimated cost" row now estimates from the whole run (test `message-provenance-run-totals`). The two Redis scripts were
  also run against a real Redis 8: the same field written twice counts once, and the key expires.
- A step record that failed to write is not marked, so such a run shows a total one step short (the failure is logged).

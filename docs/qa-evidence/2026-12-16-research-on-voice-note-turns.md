# QA evidence - research-on-voice-note-turns

Batch: research-on-voice-note-turns
Date: 2026-12-16
Commits: c9d8d9c27, 423ca9716, 2d55b7f57
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux container (node:24-bookworm), `npx vitest run` on 6 files (3 new + 3 neighbouring research specs): Test Files 6 passed, Tests 60 passed (60). New: 7 utility cases, 7 service cases, 1 enricher case.                                                                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | In the same container, in apps/claw-chat-service: `npx eslint` on the 6 changed files and `npx tsc --noEmit -p tsconfig.json`: no output.                                                                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs a deployed stack and a real voice note; to be tried live after deploy (log line `research: skipped` must be absent).                                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI file changed; the work-log step is an existing kind.                                                                                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers a voice-note turn with research on; to be checked live after deploy.                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | The plan gate (`hasResearchAccess`, explicit-mode access) is untouched and runs after the intent is chosen; not tried live.                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The production thread showed no research on a voice-only turn; the live replay waits for the deploy.                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | Labs still do not read the transcript (named gap); live proof waits for the deploy.                                                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or claim changed; research cost follows the existing mode.                                                                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | Neighbouring `auto-research-resolution.spec.ts` (19 tests) and both `research-enricher.manager.spec.ts` files passed in the same run; the wider chat-messages suite was not run (rule 77 item 14).                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Security review finding (a transcript could supply an address to open) fixed: every web address is removed from the spoken topic. `npx vitest run spoken` in Linux: 9 passed, including the two address cases. The transcript stays an owner-checked read of the user's own file. |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One bounded read of the turn's files, only when nothing was typed and research is on.                                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string added; Arabic transcript covered by a unit test.                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guide paragraph and change note written; hooks and GitHub not read yet.                                                                                                                                                                                                   |

## Findings

Root cause: `runResearchIfRequested` in `chat-messages.service.ts` skipped research whenever the typed text was
trivial, so a voice-note-only turn never searched. Fixed by researching the delivered transcript.

## Open gaps

Compare and the labs still take their query from `content` (reported honestly, not researched). L03, L05, L06, L08,
L09: live proof after deploy, by the lead. L15: after push.

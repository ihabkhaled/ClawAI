# QA evidence - narrow-screens-maths-stopped

Batch: narrow-screens-maths-stopped
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: claw-frontend components/chat, lib, utilities 659 files, 11336 tests passed; claw-chat-service stopped-answer-metadata, assistant-metadata, parallel-execution, model-turn 4 files, 71 tests passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | npm run typecheck in both workspaces clean; tools/lint/lint-files.mjs on changed files clean; npm run build in claw-frontend compiled                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the running stack is built from older code and may not be restarted; the stopped flag is proved by unit tests only                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the fixes themselves were not seen in a browser (same reason); the existing UI was checked at 390px in en, ar, fa: .clawai-lab/next/qa/browser-narrow.md                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers maths or the stopped line                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan rule changes                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | new formula and stopped line not yet seen on any device width                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the new build on a running stack                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the two low findings are addressed: answerStopped line, and KaTeX drawing with prices left as text (markdown-math.test.tsx)                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim changes; a stopped run is billed as before                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | the existing markdown, chat component and i18n suites pass unchanged                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | KaTeX runs after rehype-sanitize with trust false, maxExpand and maxSize; a javascript: href draws no link (test). npm run security:check NOT RUN                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | KaTeX is a separate on-demand chunk in the build output; bundle size and screen reader not measured                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | chat.stoppedNotice added to all 13 locales and the type; i18n tests pass; RTL paragraph direction test passes                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | frontend CLAUDE.md and chat service guide updated; knowledge build and GitHub gates not run (no commit)                                                                                                     |

## Findings

Fixed: cancelled answers carried no stopped mark; maths showed as typed. Open: public share pages still show maths source; lab answers carry no stopped mark.

## Open gaps

L03, L04, L05, L07, L08, L13, L15: the lead, after the patch is applied and the stack rebuilt.

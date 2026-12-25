# QA evidence - attached-app-named-media-turn

Batch: attached-app-named-media-turn
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: the two specs failed first without the change (17 of 24 chat, 3 of 4 routing). With it: chat (attached-app, media tools, publishers, file-turn, routing consumers) 62 files, 5434 tests; routing module 82 files, 5312 tests |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean for chat-service and routing-service; the commit hooks (lint-staged) passed; tunables:check OK. Build: not run                                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed. Reported live on v1.340.0: "Draw a diagram with <app>" started a billed image                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no screen changed                                                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no e2e spec drives a connected app                                                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan gate changed                                                                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the release: repeat the image, diagram, video, audio and file wordings with an app attached                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the 13 languages have wordings that start no maker (25 for fa, hi, ja, th, zh) and near misses that keep it; one common word of an app name (Google, Microsoft, canvas, AI) keeps it; fakes only                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | money: fewer billed generations; no price or limit changed; not measured live                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | the same two runs, on v1.340.1 plus the waiting video pack r2b: no failure                                                                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 3 PASS, 0 FAIL, 4 SKIPPED (osv-scanner and gh not installed). The new field only takes makers away and comes from the user's own message                                                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | string checks on one message; no call                                                                                                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | all 13: cue words for en, ar, fa, fr, es, de, it, pt, ru; hi, ja, th, zh matched by the name standing in their script, with exclusions; cases in the chat spec; no user-facing text. Wordings not checked by a native speaker        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | guide updated in the patch; GitHub gates are read by the lead after the push                                                                                                                                                         |

## Findings

- Routing got only the words of a message, so it could not know an app was attached and chose a maker.

## Open gaps

- L03, L08: after the release. L15: lead.

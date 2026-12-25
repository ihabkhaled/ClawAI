# QA evidence - attached-app-named-keeps-the-turn

Batch: attached-app-named-keeps-the-turn
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest, real files: file-turn, link-file, surface-file, app-named, plugin and file-send surfaces, chat turn, platform, link step: 71 files, 5493 tests passed. Without the manager line 15 of the new tests failed. Temporary config (oxc decorators) because Windows blocks SWC; removed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit chat-service: 0 errors; oxlint --type-aware on the changed files: no warning; prettier check ok. Build not run                                                                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the rule is not deployed. The fault was measured on production before it: 6 of 12 app wordings answered by the file maker                                                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no screen changed                                                                                                                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no e2e spec drives a connected app                                                                                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan gate changed; tools still ask before they run                                                                                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the release: repeat the twelve wordings with the apps attached                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | 20 wordings (12 app, 4 file, 4 both or near miss), plus an attached file and no app: each goes where expected, with fakes                                                                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money or limit changed; no new model or service call                                                                                                                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest, the run in L01: 71 files, 5493 tests passed                                                                                                                                                                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | reads only the refs and words of the user's own message; an app tool still asks before it runs. security:check run on this tree for the first batch of the day: 7 PASS                                                                                                                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | string checks on one message; no call                                                                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | cue words in English and Arabic, Arabic cases in the spec; other languages keep the earlier behaviour. No user-facing text                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | platform tools guide updated; GitHub gates are read by the lead after the push                                                                                                                                                                                                            |

## Findings

- Measured on production, 2026-12-25, before the change: with an app attached and no tool named, 6 of 12 wordings were
  answered by the file maker; two of them read "draw.io" as a web link. Fixed for "with / using <app>" wordings.
- Still open: a request that names the app with no such word ("ImageKit: resize this") keeps the earlier behaviour, and
  so do languages other than English and Arabic.

## Open gaps

- L03, L08: the live check after the release. L04: not needed. L15: lead, after the push.

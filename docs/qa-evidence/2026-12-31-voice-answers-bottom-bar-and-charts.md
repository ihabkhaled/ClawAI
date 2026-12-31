# QA evidence - voice-answers-bottom-bar-and-charts

Batch: voice-answers-bottom-bar-and-charts
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

Web only: voice answers to the question panel, limit reset in local time, the bottom bar strip, chart labels on a phone.

| Lane | What                             | Status         | Evidence or reason                                                                                                                                                                                                                                                |
| ---- | -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | vitest over the touched frontend folders (charts, chat, layout, research, hooks, utilities, i18n): 12325 passed, 0 failed                                                                                                                                         |
| L02  | Typecheck, lint and build        | PASS           | frontend typecheck exit 0, oxlint --quiet on the changed files clean; production build not run here (GitHub CI)                                                                                                                                                   |
| L03  | Manual API test                  | NOT_RUN        | no route changed; the existing /files/transcribe-text was not called from the new button on a running stack                                                                                                                                                       |
| L04  | Manual browser test              | PASS           | bottom bar only: headless Chromium at 390x844 on the local stack, 6 pages, before and after screenshots. Voice answers, reset time and the new chart labels were not looked at in a browser                                                                       |
| L05  | Automation e2e                   | PASS           | tests/e2e/mobile-menu.spec.ts, the "half cut" cases: 6 of 6. The older cases of that file were not run                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no permission or plan check changed                                                                                                                                                                                                                               |
| L07  | Device matrix                    | NOT_RUN        | the strip was seen at one phone width in left-to-right and right-to-left; no landscape, no real phone, no Safari                                                                                                                                                  |
| L08  | UAT                              | NOT_RUN        | no recording was made with a real microphone                                                                                                                                                                                                                      |
| L09  | Product verification             | PASS           | the words of a voice note only fill the field and Send waits for them; component specs cover one question and all questions                                                                                                                                       |
| L10  | Business verification            | PASS           | transcription is billed by the existing route; the reset time is worked out from the same UTC windows the server uses                                                                                                                                             |
| L11  | Regression                       | PASS           | the frontend folders above                                                                                                                                                                                                                                        |
| L12  | Security                         | PASS           | security:check 7 PASS, 0 FAIL, 0 SKIPPED; upload entry point guard 82 of 82; the recording goes through the scanned route and nothing is stored                                                                                                                   |
| L13  | Performance and accessibility    | NOT_RUN        | no load run and no screen reader                                                                                                                                                                                                                                  |
| L14  | i18n                             | PASS           | new texts in the 13 locales, parity tests green; bottom bar labels checked in all 13; no native reader                                                                                                                                                            |
| L15  | Docs and GitHub gates            | PASS           | docs shipped with the change; v1.367.5 is live: on 4984e95d2d CI, CodeQL, Lighthouse, Start check, ai-native-os and the wiki publish passed, and the production deploy (Release run 53040917904, commit 525321d134) finished with success on 2026-12-31 22:35 UTC |

## Findings

- The strip opened with its first tab cut in half on pages further along, and Japanese and Chinese labels broke inside a word.
- The donut legend broke words beside the ring, and bar and line chart text was about 5px on a phone.

## Open gaps

- L03, L04, L07, L08: record a voice answer, and look at the charts and the reset time, on a real phone (next test round).
- L13: a screen reader pass on the microphone buttons (next test round).

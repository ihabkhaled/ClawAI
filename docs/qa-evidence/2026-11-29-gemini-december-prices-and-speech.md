# QA evidence - gemini-december-prices-and-speech

Batch: gemini-december-prices-and-speech
Date: 2026-11-29
Commits: the fix(gemini) commit that adds this record
Verdict: DONE

Owner decision: match Google's official Gemini prices. Google's December changes: 2.5 Pro is served and billed
as 3.8 Flash from 2026-12-01; the 2.5 and 3.1 preview TTS models shut down 2026-12-18.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | routing router-models + assistant-models 520, image audio 59, chat speech 217, connector 893, shared media-output 43                                                                                                                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing, image, chat, connector typecheck 0; root eslint `--max-warnings 0` on changed files; shared-utilities build 0                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `ttsAttempt ... model=gemini-3.8-flash-lite-tts outcome=SUCCEEDED`; routing seed v18 rows read from the database: 2.5 Pro active 1500000/150000/7500000, 3.8 TTS rows active, TTS_VOICE moved, 3.8 rows EXPOSED                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen change; the player downloads the same WAV segments as before                                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-gemini-38-speech.mjs` 7/7 (read aloud and speech generation, one valid WAV each)                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or cost-class change: 2.5 Pro stays PREMIUM, the TTS rows STANDARD like the ones they replace                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A reply read aloud plays as one file; all 30 saved Gemini voices accepted by the new model                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Finished WAV passed through (never double-wrapped), old PCM still wrapped; only a voice row still on the old default is moved                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Prices read word for word from Google's pricing page; 2027 prices used (half price until 2026-12-31, same policy as the 3.x rows). From deploy until 2026-12-01 a 2.5 Pro call is priced at the new rate while Google still bills the old one |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full connector and affected suites; other price rows unchanged (spec pins them)                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Probes read the key inside the container and never printed it; migrations are fixed SQL with no input; `npm run security:check` before commit                                                                                                 |
| L13  | Performance and accessibility                                           | PASS           | Same single provider call; WAV passthrough skips a copy                                                                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed                                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | service notes (routing, image, chat, connector), image service guide, PAYG page, change note; security:check reads GitHub alerts                                                                                                              |

## Findings

1. 3.8 TTS answers `audio/wav` with a C2PA chunk; wrapping it again would have put a header inside the audio.

## Open gaps

- `gemini-2.5-flash-lite` audio input ($0.30/M) is still billed at its text rate ($0.10/M).
- Production proof needs the deploy.

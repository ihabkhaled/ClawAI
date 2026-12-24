# QA evidence - transcripts-real-words

Batch: transcripts-real-words
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux check of the whole workspace: Test Files 210 passed , Tests 2989 passed                                                                                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | types, lint and format PASS in file-service (Linux check of this exact batch)                                                                                                                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed version; the production round after the release sends one quiet and one normal recording                                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The only text on a screen is one admin setting; checked in the production round                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec covers a transcription                                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, role or plan changed; the setting uses the existing admin routes                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Same production round as L03                                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A silent recording is no longer answered with time stamps or sound tags as if they were words. Spec transcript-speech.utility                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A read refused by the plan's monthly limit answers 402 PROVIDER_COST_BUDGET_EXCEEDED, says the plan limit is reached, never "add credit", and calls no provider. Specs transcription-plan-limit and transcription-read.manager |
| L11  | Regression (neighbouring features still work)                           | PASS           | A plain credit refusal and a clamped hold keep their old code (same specs). The full file-service suite ran with L01                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` at 22:02: 7 PASS, 0 FAIL, 0 SKIPPED. ffmpeg still gets a fixed argument list; the every-byte-scanned spec passes                                                                                      |
| L13  | Performance and accessibility                                           | PASS           | One short ffmpeg level read per recording, no new provider call                                                                                                                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The new admin setting has its text in all 13 languages (registry-setting-text/file.ts)                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | file-service CLAUDE.md, service-guide-file, environment-variables; GitHub checks are read by the landing                                                                                                                       |

## Findings

- A recording with only time stamps such as `[00:00] 00:02` was stored as words. Fixed.
- `POST /files/transcribe-text` answered "credit empty" when the plan limit was the reason. It has its own code now.

## Open gaps

- The -35 dB limit is a setting; it is not measured on quiet real recordings yet.
- The event `file.transcribe_failed` still carries INSUFFICIENT_CREDIT for a plan limit, with the right sentence. The shared type gets
  the new value with the plan-limit batch.
- L03, L04 and L08 follow on production after the release.

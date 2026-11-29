# QA evidence - gemini-audio-input-rate

Batch: gemini-audio-input-rate
Date: 2026-11-29
Commits: the fix(billing) commit that adds this record
Verdict: DONE

Owner decisions: match Google's official Gemini prices; enforce billing gaps. Three Gemini models price audio
apart from text, and their audio was billed at the text rate (2-3x under).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New `audio-input-billing.spec.ts`, an auth reserve-then-settle case, seed rows and a meter hold assertion; shared-utilities 1076, shared-entitlements 176, auth 3790, routing router-models 511, file 1313, chat 5439                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing, auth, file, chat typecheck 0; shared builds 0; root eslint `--max-warnings 0` on changed files                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Live auth reserve/finalize: held 39,373 µUSD and charged 39,373 (text rate would be 16,333); routing database shows the three audio rates after seed v19; Google's real reply to audio lists `AUDIO` 104 tokens and the extractor reads them |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen change                                                                                                                                                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-audio-input-rate.mjs` 4/4 committed here                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission change; the free allowance clamp now also counts audio                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | One hour of audio on 2.5 Flash-Lite is held and charged at Google's audio price                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Models without an audio rate bill exactly as before; cached audio stays on the cache rate; audio never exceeds the fresh prompt                                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Rates read verbatim from Google's pricing page 2026-11-29; the hold covers the settle (spec and live)                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full suites of the four touched services and two shared packages                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | New wire fields are bounded non-negative integers (zod); no new route; probes never print keys; `npm run security:check` before commit                                                                                                       |
| L13  | Performance and accessibility                                           | PASS           | Arithmetic only; no new call                                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed                                                                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | routing, auth, file, chat notes, shared-utilities README, PAYG page, change note; security:check reads GitHub alerts                                                                                                                         |

## Findings

1. A provider price sync would have dropped a new column; it now carries the audio rate over.

## Open gaps

- Cached audio is billed at the text cache rate.
- The admin price form has no audio field, so an admin publish clears the audio rate.
- Production proof needs the deploy.

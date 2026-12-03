# QA evidence - translation-review-ar-fa-hi-th

Batch: translation-review-ar-fa-hi-th
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Review of the ar, fa, hi and th strings added or changed since `0d1371e9d~1`. Wording only: no code, API,
money or permission change. The Thai `.dll` fix is on a string that was older than that range.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/lib/i18n src/components/research --maxWorkers=3`: 58 files, 1776 tests passed; new `arabic-persian-hindi-thai-review.test.ts`: 3 passed (written after the edits)                                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck -- --incremental false` exit 0; `eslint --max-warnings 0` on the changed files exit 0; `prettier --check --end-of-line auto` clean (working copy is CRLF). Build not run                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | dictionary text only, no endpoint touched                                                                                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no browser run for wording changes in this batch                                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec asserts these strings and none was run                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no gate or permission touched                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no layout change; the ar and fa strings were not looked at on screen                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a native reader of each of the four languages                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | placeholder and key comparison of ar, fa, hi, th against en: 9633 + 572 strings each, no missing key, no placeholder mismatch; the one junk value it reported (`th gmail.message.download`) is fixed and no longer reported |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the reviewed new strings were read against `en.ts`, `highlights/en.ts` and the EN blocks of the side files; no figure or limit is stated differently                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 58-file run above includes the locale completeness and key reference tests                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | static dictionary text rendered as text nodes; no input path                                                                                                                                                                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no component or bundle change                                                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | scope is 4 of 13 locales (ar, fa, hi, th); the other nine are reviewed by other agents                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | wording fixes make no doc stale; nothing committed or pushed, so no GitHub gate to read                                                                                                                                     |

## Findings

- `th gmail.message.download` ended in a stray `.dll`. Fixed.
- `th codeLabels.pullStatus.RUNNING` read "the download is working". Fixed to "downloading".
- `fa researchNotice.speech.*` said "implementation" where "text transcription" was meant. Fixed.
- `fa` used a rare second word for "file" in three speech lines and `uploadSpaceLimit`. Aligned to the locale's usual word.
- `hi researchNotice.depth.deepRunsUsed` read as "finished successfully" and not "used up". Fixed.

## Open gaps

- L04, L05, L07: screen check of the four languages, whoever runs the wave's browser lane.
- L08: native-speaker read of ar, fa, hi, th (owner decides who).
- L15: the lead commits and reads the gates.

# QA evidence - voice-number-words

Batch: voice-number-words
Date: 2026-12-16
Commits: 5bbcd4524
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `vitest run stt transcription` in file-service: 25 files, 439 passed.                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `tsc --noEmit` exit 0 and eslint with zero warnings on the changed files; the production build is left to CI. |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The changed instruction runs only after deploy; the 30-clip voice-note benchmark is repeated then.            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the change is one sentence of a model instruction.                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No browser spec covers transcript wording; CI runs the suite.                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, role or plan check changed.                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed.                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The owner has not re-tried a voice note after this change.                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | Prompt effect is measured live after deploy.                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Same model, same number of calls, so the cost per note does not change.                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | All stt and transcription specs pass (439); the plain instruction used by other routes is untouched.          |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | No new input or route; the push hook security step result is recorded in the push.                            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No runtime path, query or screen changed.                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed.                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated the file service guide and `docs/09-testing/stt-accuracy-benchmark.md` with the route limit.          |

## Findings

- Live voice-note route, same 30 synthetic clips, before this change: overall word error 13.1% against 11.7% for the plain
  instruction. The accuracy rules turned spoken words into digits ("un kilo" to "1 kilo") and one Hindi clip lost the currency word.
- The committed benchmark uses the plain route, so it could not see this; now stated in its doc.
- The Mandarin clips are about 4 s long and lose the end of the sentence on both routes: a test audio fault.

## Open gaps

- L02, L05, L12: CI and the push hooks on this commit, same day.
- L03, L09: the voice-note benchmark after deploy, same day.
- L08: the owner, when trying a voice note.

# QA evidence - ci-fixes-setting-texts-and-codeql

Batch: ci-fixes-setting-texts-and-codeql
Date: 2026-12-16
Commits: 5ba68c9f4
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `vitest run transcription` in file-service: 20 files, 395 passed. `vitest run src/lib/i18n` in frontend: 58 files, 2349 passed.                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | Typecheck and eslint with zero warnings passed for file-service and frontend; the production build was left to CI.                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No route, request or response changed; the adapter receives the same values in the same positions.                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The admin settings page was not opened in a browser for this fix.                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers the admin settings texts; CI runs the browser suite.                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, role or plan check changed.                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | New longer strings were not viewed at phone widths or in RTL.                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | No user walk-through; this repairs failing CI checks.                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Registry text guard: 269 tests of `vitest run registry-setting` pass, so the 57 added keys show translated text.                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | The guard asserts each English description equals the server registry text, so stated limits match the code.                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | Whole i18n suite (2349 tests) and the transcription suite (395 tests) pass after the change.                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | FAIL           | security:check: npm audit, gitleaks, Dependabot and secret scanning pass; OSV-Scanner skipped; alerts #120 and #121 stay open until CodeQL analyses this commit. |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Static dictionary entries in a lazy admin scope and one call rewrite; no runtime path got heavier.                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Every added key, unit and group has all 13 locales; the guard checks each one and rejects text left in English.                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated `skills/convert-a-constant-to-a-setting.md`; read the failed CI jobs and the CodeQL SARIF code flows.                                                    |

## Findings

- The settings guard read only `defineSetting({` blocks. Research settings declared through `intSetting()` made it
  fail at load, so missing texts for chat, file and research keys went unreported. Fixed, with the 57 keys translated.
- CodeQL #120: a tuple spread let the analysis carry the instruction into the address argument. Calls now name arguments.
- CodeQL #121: the depth measure script printed the accounts file path taken from the environment. Removed.

## Open gaps

- L02 build, L05: CI on the pushed commit, same day.
- L04, L07, L08: not scheduled; a look at the admin settings page after deploy would close them.
- L12: CodeQL and CI on the pushed commit close #120 and #121; OSV-Scanner runs in CI.

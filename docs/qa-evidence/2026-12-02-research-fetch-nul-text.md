# QA evidence - research-fetch-nul-text

Batch: research-fetch-nul-text
Date: 2026-12-02
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/modules/fetch` in apps/claw-research-service: 35 files, 389 tests pass; the new `fetch.service.nul-text.spec.ts` failed first (cache and job got `before\0after`) and passes after the fix. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean (the first version failed on a null title, fixed with overloads); eslint and prettier clean on the three changed files.                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No curl: a NUL in extracted text cannot be produced on demand through the real fetch chain on the dev stack.                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No UI flow changed.                                                                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | One cleaning step for every caller; no role or plan involved.                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Not walked with a real PDF carrying a NUL; the unit spec is the proof.                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The owner listed "PDF zero-byte DB error". file-service was fixed in track D3; this is the research-service half that D3 found (the failure seen in the 2026-12-01 research QA).                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or plan changed.                                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | All 35 fetch spec files pass; text without a NUL comes back as the same string (second spec case).                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | Removes a character from stored text; no route, secret or input surface changed.                                                                                                                                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One includes() check per write, linear.                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed.                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | research CLAUDE.md updated; the GitHub checks have not run yet.                                                                                                                                                 |

## Findings

- A fetched PDF or page whose extracted text holds a NUL character failed the cache and job write with a database error; the text is now cleaned before both writes.

## Open gaps

L03, L08 and L15: the lead reads the GitHub gates after the push.

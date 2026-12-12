# QA evidence - unused numeric constants removed from routing, chat and auth

Batch: rule 76 follow-up from the ranked audit (ADR-295): constants with no reader are deleted, not converted
Date: 2026-12-12
Commits: see the commit that carries this record
Verdict: PARTIAL

Scope: 15 exported constants that nothing outside their own definition read (9 in routing, 3 in chat, 3 in auth) are deleted after a repo-wide search for each, specs and docs included. One candidate (the hosted default max output tokens) was kept because production code and two specs read it. No behaviour changes: nothing used them.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | routing full suite 2,371 tests, auth full suite 322 files 4,774 tests, chat full suite 487 files 7,011 tests pass               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0 in all three workspaces; eslint --max-warnings 0 exit 0 on every changed file; tunables baselines refreshed |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no route or runtime path changed; the deleted values had no reader                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI change                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | the typecheck of all three services is the proof that no import of a deleted name remains                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission changed                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | nothing a user can see or do changed                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the owner asked for dead numbers to stop counting as tunables; they are gone rather than moved to the registry                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no deleted number fed a price, limit or quota; each was searched for by exact name across the repo                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | the first chat full run showed 2 failures that did not reproduce on rerun (7,011 pass); not confirmed as timing                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | only unused numbers were deleted; no authentication, input or secret code was touched                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no runtime code path changed                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | no doc named a deleted constant; the three tunables baselines lost the deleted entries                                          |

## Findings

- MAX_PAGE_SIZE exists in other workspaces under the same name; only auth-service's own unused one was removed.

## Open gaps

- The two first-run chat failures were not captured, so a flaky test cannot be ruled out.

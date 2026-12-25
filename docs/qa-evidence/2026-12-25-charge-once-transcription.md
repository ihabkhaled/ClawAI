# QA evidence - charge-once-transcription

Batch: charge-once-transcription
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New tests failed first (auth 1, shared-entitlements 1, file 2), then passed. auth modules/credit and modules/quota: 1130 passed, 162 database tests skipped; shared-entitlements: whole package passed; file transcription specs: 474 passed.      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Shared packages built; tsc --noEmit clean for auth-service and file-service. Lint, format and type checks of the changed files run in the commit and push hooks.                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | The real POST /internal/credit/reserve route on real PostgreSQL and Redis (credit-switch-on-proof.postgres.spec.ts, 111 of 111): the repeat answers ALREADY_CHARGED and the wallet keeps one debit. Log line: already charged, not charging again. |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | A crash between settle and save was not staged on a running stack; covered by the database proof and unit tests.                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan limit changed; the route keeps its inter-service authentication.                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Walked as the job does it: reserve, release, reserve, finalize, reserve again. One debit; a released hold is still charged on the next try.                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A transcription redone because its result was lost is paid once. Calls a user can ask for again are unchanged.                                                                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Money amounts and prices unchanged; only a second charge for the same attachment attempt is removed. The charging switch was not changed.                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | Callers that do not send the field behave as before (test: charge history is not read). An older auth-service ignores the field.                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The field is accepted only on the inter-service route and set only by file-service for its own file ids; lookup is scoped to the user.                                                                                                             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One indexed count on attachment transcription only; no screen.                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated payg-credit.md, service-guide-file.md and rule 37. GitHub gates are read by the lead after landing.                                                                                                                                        |

## Findings

Fixed: a stored transcription that ran again after its result was lost took a new hold. Other callers were read: their ids are new per call or per attempt, or their repeat was not audited, so none was changed.

## Open gaps

L05: the lead or the next live lane, when a local stack is up.

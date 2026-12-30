# QA evidence - compare-live-lanes

Batch: compare-live-lanes
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Found while filming: a Compare run in the normal chat put every model's words in one bubble, glued together; the
result cards cut model names to `models/...` and did not follow the order the models were picked.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: frontend 17 files, 89 tests (lane text, card order, stream hook); chat parallel-execution 2 files, 32 tests |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit on the frontend; lint and typecheck by the commit hooks                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the lane index is stored by a background run; not checked on a live stack yet                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | to be checked on the live site after the deploy                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers a live Compare run                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no gate or permission changed                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | the card name now wraps instead of being cut; not viewed on narrow widths                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the deploy                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | each model's words stay under its name; cards follow the pick order; rows written before keep their order           |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or public copy changed                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | the stream hook's replay-gap, segment and single-model tests pass unchanged                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | no new input: the label is the model name already shown, rendered by the same markdown renderer as the answer       |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one string join per streamed frame over at most five lanes                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text added                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated; GitHub checks are read after the push                                                                 |

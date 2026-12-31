# QA evidence - agent-run-until-done

Batch: agent-run-until-done
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

The coding agent stopped before the work was done. Owner's runs of 2026-12-30: one ended "completed" after 146
characters and one after 231, both Arabic. A third died with a 400 after the model spent 9,149 output tokens thinking
and returned nothing. Money: a run that asks "shall I continue?" now costs one extra model turn, and an empty reply is
asked again at most twice (each retry is another paid call; approved by the owner).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service vitest, runtime-v2 and chat settings specs: 73 files, 1093 tests passed                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean on chat-service; lint and typecheck by the commit hooks                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed yet; no paid run made                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives a coding run                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed; every turn still passes the token and credit chokepoint            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the owner's next long run                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: Arabic announcement read as work owed; "shall I continue?" corrected once; read-only run may still ask  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | retries capped at 2 by the setting's own ceiling; the extra turn is one; both are stated above and in the docs |
| L11  | Regression (neighbouring features still work)                           | PASS           | all runtime-v2 loop specs pass                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL; no new input path; patterns are anchored on the last two sentences               |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | string checks on the reply ending only                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text added; detection covers English and Arabic only, stated in the guide                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | guides updated; GitHub checks are read after the push                                                          |

## Open gaps

- A model can still stop with a reply no phrase list matches, above all in a language other than English or Arabic.

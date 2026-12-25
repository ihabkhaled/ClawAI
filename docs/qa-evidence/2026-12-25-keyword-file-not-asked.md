# QA evidence - keyword-file-not-asked

Batch: keyword-file-not-asked
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | routing module specs: 82 files, 5354 passed; 19 of the 42 new cases red before                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | lint and typecheck by the commit hook                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack here                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec covers the keyword detector                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The rule reads only the message                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The three reported messages stay chat; a PDF or spreadsheet made from a document is still a file |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or text shown to users changed                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | Every earlier routing case passes                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Fixed word lists on one message; no new input or permission                                      |
| L13  | Performance and accessibility                                           | PASS           | Runs only after the detector already said file                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Cases in en, de, fr, es, it, pt, ru, ar, fa, hi, ja, zh, th                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                                                 |

## Findings

The keyword detector, used when no file list is read, made a file from "write a css file upload button", "make a
dropdown with file types" and "give me 5 facts from the document".

## Open gaps

L03, L08, L15: after the deployment. Other wordings of the same two cases may still make a file; the sentences are
made up, not from real users.

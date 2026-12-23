# QA evidence - sheet-totals-and-honest-edits

Batch: sheet-totals-and-honest-edits
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

Faults that reading every cell of the files from the live site (v1.328.4) found.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux checkout of main plus this change: routing module 5,265 passed; chat file-turn 4,675 passed. A test for each fault                                                                                                                                                                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing and chat: tsc clean, type-aware oxlint 0 findings on the changed files                                                                                                                                                                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | The new rule in the prompt with the real classifier model (gemma4:31b, the prompt and gate of the service): 10 stated values in 5 languages, 9 read as an edit; 12 chat messages, 12 stayed chat                                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the reply has one more sentence of an existing kind                                                                                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The e2e spec scripts the answer of the model, so it cannot reach these faults. The live chats run again after the deployment                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | No route or plan changed. Live on v1.328.3: Free was stopped at its daily file limit in clear words, Starter and Pro made files                                                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Live on v1.328.4, 24 everyday changes of a workbook, a contract and a table, each file opened and read: 5 faults, all fixed here. Compare, Consensus and Escalation gave one file each, Stop left no file, an email went to the own address once and a second confirm was refused                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: a new amount under a total goes into it; an edit that changes nothing is said, not handed over; the reply names the changed cells; a value stated beside a file is a change; one file in two types is one file, also for sending, where one older test asked (nothing is sent before the confirm) |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit changed. A refused plan asks the next writer as before, and its tokens come back when no file is made                                                                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | One older test changed on purpose: two files with one name in different types no longer ask before a send; two different files still do. Joining and comparing keep every file (test)                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Text of a cell is shown in the reply as code, cut at 40 characters, with backticks removed, so it cannot become a link (test). The new patterns have one run of digits each and no nested repeat                                                                                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | A few passes over the cells already read, for at most 500 planned edits                                                                                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | No text added: the sentence "Changes" exists in every locale. Requests measured in English, Arabic, French and German                                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done: routing and chat guides, this record. GitHub checks and the deployment are read after the push                                                                                                                                                                                                  |

## Findings

- **A total that left the new row out.** The new row was right and stood under the last counted row; the total kept its old range in 3 of
  7 workbooks. The sum was wrong and nothing said so. The program now widens the range itself.
- **The same file handed over as done.** "Make the total bold" wrote the same word into the same cell. Such a plan is refused.
- **"Sort by age" joined two files,** because the csv and the xlsx made from it were both taken.
- **"Sound only" in Arabic was read as speech** in 2 of 9 runs on three accounts.
- **"Tenant is Ali", "rent 450", "omar is 28"** got a chat answer about the file instead of the change.
- **"Save it to my drive"** asked which of two types of the same file.

## Known limits

- Deleting a row or a column of a workbook empties its cells; the empty row stays. The reply names the emptied cells.
- Formatting (bold, colours) of a workbook is not possible; the reply says that nothing was changed.
- Saving to Google Drive was tested up to the connection: the test account has no Drive.

## Open gaps

1. L05 and L15, lead, after the deployment: the requests of L08 again, with every cell read.

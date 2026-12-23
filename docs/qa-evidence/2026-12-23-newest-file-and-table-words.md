# QA evidence - newest-file-and-table-words

Batch: newest-file-and-table-words
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

Small faults that the live retest of v1.328.3 found in short file requests.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux checkout of main plus this change: routing module 5,264 passed; chat file-turn 4,669; the office-edit and mail-merge specs of the convert worker (see Findings). A test for each fault                 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing, chat and convert worker: tsc clean, type-aware oxlint 0 findings on the changed files                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Live v1.328.3, API: "sound only" then "first 2 seconds only" three times; the log says `sources=FILE2` (the first video) twice and `FILE1` once. That is the fault fixed here                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The e2e spec scripts the answer of the model, so it cannot reach these faults. The live chats run again after the deployment                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan changed                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Walked on v1.328.3: a row above a total, "add water 90 in planned", a name the sheet does not hold, a second change of a clip. Each fault found is a test here                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: a short change that names no file is about the file just made; "of the video", a file name or "the previous one" keeps the choice of the model; a table takes no watermark unless the word is there |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price, limit or text changed. A refused plan asks the next writer as before, and its tokens come back when no file is made                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | No older test changed; packing, joining and comparing several files keep them all (test)                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input or route. The new patterns are simple lists or one character class. The one open code scanning alert (a tag filter in a test helper) is fixed here                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | A few string comparisons per short message                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | No text added. The reply for a missing place exists in every locale; watermark words in many languages, tested in English, Arabic, Spanish and Chinese                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done: routing and chat guides, this record. GitHub checks and the deployment are read after the push                                                                                                    |

## Findings

- **The file it was made from.** After "sound only", "first 2 seconds only" cut the first video in 2 of 3 runs, and once both files. The
  words alone said it right; they now decide between a file and the one it was made from. The words also ignored "of the video" and a
  file name when no model answers; fixed.
- **A total that counted itself.** A new row went below the total and the total's range took in its own cell, 1 of 3 runs. Refused; the
  next writer is asked.
- **"Water" read as "watermark"** on a table, 3 of 3 runs. It is a change of the table.
- **"Making the file failed. Try again"** for a name the sheet does not hold. The reply now asks which text or cell to change.
- **A test helper** dropped tags with a pattern that code scanning marks as unsafe. It now splits the text.

## Open gaps

1. L05 and L15, lead, after the deployment: the four requests of L08 and the 25 chats again.

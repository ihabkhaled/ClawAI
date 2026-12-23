# QA evidence - overloaded-reading-model

Batch: overloaded-reading-model
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

Two faults from the live retest of v1.328.6.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux checkout of main plus this change: routing module and its managers, 5,270 passed. New: siblings of an overloaded model are asked, each once; a refused key still ends the provider; a failed reading is asked again; one trim of two types of one file gives one file                                                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | routing: tsc clean, type-aware oxlint 0 findings on the changed files                                                                                                                                                                                                                                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Production logs of 09:09 to 09:11 UTC: 13 answers 503 for the two reading models while the chat service got 200 from the same provider for other models; `run: chain exhausted attempts=1`. The two next models with the real prompt: ordinary chat stayed chat 5 of 5 on both; they miss some edits, which then get an answer in chat |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | An overload of the provider cannot be made on purpose; the live chats run again after the deployment                                                                                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, role or plan changed                                                                                                                                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Live on v1.328.5 and v1.328.6: sound only in Arabic 3 of 3, first 2 seconds 3 of 3 with one duplicate (fixed here), save to Drive asks for the confirmation, 20 turns of every file family right, HEIC included, until the overload began                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: another provider is asked before the siblings of an overloaded model; a model the admin did not publish is never added                                                                                                                                                                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Every call keeps its own reserve and release; a failed call costs nothing. No price or limit changed; the attempt limit and the deadline of the published configuration hold                                                                                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | All older router tests pass unchanged, the 300 cases of the routing lab with the same counts (220 passed, 68 unavailable, 12 exhausted)                                                                                                                                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No input, route or secret touched. A refused key still ends all calls to that provider                                                                                                                                                                                                                                                 |
| L13  | Performance and accessibility                                           | PASS           | A 503 answers in about 250 ms, so the whole walk stays inside the 5 second deadline                                                                                                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text changed                                                                                                                                                                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done: routing guide, misclassification runbook, two records. GitHub checks and the deployment are read after the push                                                                                                                                                                                                             |

## Findings

- **Advice instead of a file.** For two minutes the two models that read messages were overloaded. The first 503 ended the walk, because
  every published model belongs to one provider, and the word rules alone did not read "excel sheet of home costs".
- **A failed reading was remembered for a minute,** so sending the same words again did not help.
- **"First 2 seconds only" gave the same sound twice** in 1 of 3 runs: clip.mp4 and the clip.mp3 made from it were both taken.

## Known limits

- When every model of Ollama Cloud is down, only the word rules read a message. A model of a second provider in the published chain
  closes this; it costs money for each message it reads, so the owner decides.

## Open gaps

1. L05 and L15, lead, after the deployment.

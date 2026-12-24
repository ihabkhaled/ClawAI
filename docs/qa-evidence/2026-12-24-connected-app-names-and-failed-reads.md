# QA evidence - connected-app-names-and-failed-reads

Batch: connected-app-names-and-failed-reads
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

A connected app is recognised by each of its product names (Jira opens Atlassian), a read that failed is marked and not
answered as fact, and a wrong tool id goes back to the model a bounded number of times. The review also closed two ways
a connected-app message could reach web search. Everything here is proven in specs; nothing was run live yet.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service, related specs: 141 files, 2400 passed, 9 skipped by the specs themselves. plugin-service consent, risk, publish and held-back apps: 9 files, 168 passed. New tests were seen failing first. Run with a temporary config that uses another compiler, because Windows blocks the usual one |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | Build not run. The rest passed: oxlint and type-aware oxlint: no findings on the changed files; prettier clean; both workspaces typecheck with 0 errors                                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the release: ask by product name, look for the platform tool call and, with research on AUTO, `AUTO skipped ... connected app`                                                                                                                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The line for a failed read is a frontend change of another batch                                                                                                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end run against a server. Specs drive the real chat chokepoint for a lab, and the real publish, consent and invoke path against a fake app server                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | No permission or plan check changed; not run live                                                                                                                                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the release: the three live faults have to be asked again                                                                                                                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | In specs: product names, edition words name nothing, a failed read is cleared only by a later round. Decided: a connected app with an everyday name (Lucid, Make) keeps AUTO search off when the word is used, because a miss would leak                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Each correction is one more metered call, bounded by the new admin setting `chat.pluginCallCorrectionsPerTurn` (2, 0 to 5). `tunables:check` OK                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | The 2400 specs cover chat, Compare, labs, research, media tools and the agent loop. Ordinary questions, also by voice, are still searched under AUTO                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Fixed: see Findings 1, 2 and 4. A mistyped id on a change: one approval card, one change. No live abuse test                                                                                                                                              |
| L13  | Performance and accessibility                                           | NOT_RUN        | Not measured. A corrected call adds a model round only when the model made a mistake                                                                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | FAIL           | Recognition uses the names of the apps, not a language. The new setting needs its text in 13 languages in the frontend; written, and the text guard fails until it is applied                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs written (platform tools guide). GitHub gates are read after the push                                                                                                                                                                                                                              |

## Findings

1. Fixed, privacy: a link in the message switched the connected-app check off, so the whole message could be sent to web
   search. Normal chat now opens the link only; Compare and the labs do no AUTO research on such a turn.
2. Fixed, privacy: a search the model promised could still run under AUTO when the app's tools had not been offered.
3. Fixed: the note about a wrong call stayed for later rounds ("call it again"), which could repeat a change already made.
4. Fixed, injection: that note quoted the refused call, whose words can come from an app's result. It is fixed text now.
5. Fixed: a failed read was hidden by another read of the same round that worked.
6. Fixed: a call sent after "no tool may be called" ended the answer with a raw error. It is dropped now.
7. Held-back apps (drawio, excalidraw, imagekit-devtools, squarespace, structurizr, tldraw): with no hints, false
   "read only" hints and destructive hints, every tool asked first, refusing sent nothing and allowing once sent it once.
   The one tool that runs without asking is drawio's reference lookup, which a person listed as a read. Making our code
   trust the "read only" hint turned the spec red for all six, so the proof is not empty.

## Open gaps

- L03, L04, L08: the lead, after the release.
- The agent engine's own AUTO research does not apply the connected-app check.
- When plugin-service does not answer, no app counts as connected, so AUTO research is not held back.
- A project known only by its own name is not recognised as private.
- The six apps were proven against a fake server, not the vendors' real ones.

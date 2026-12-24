# QA evidence - media-tools

Batch: media-tools
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Voice, pictures, single video clips, drawn videos, transcription, vendor search and code tools, their prices and admin settings.
Live on v1.334.0 with QA accounts (2026-12-24): voice, picture and single clips work; a 15 s drawn video of several scenes was made in 68 s.
A filmed video of several scenes was refused as unpriced; fixed in the next commit, and the switch stays off until it passes live.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | vitest related over every changed file of 13 workspaces in Linux: chat 12304, live 2032, file 1927 and all others pass; tests with a time limit failed only while everything ran at once and pass alone |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | typecheck of every touched workspace 0 errors; type-aware lint on the changed files with 0 warnings; shared packages built                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | Needs the deployed build and a paid vendor call; done after the deploy with one cheap call per tool, inside the owner's spend cap                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | Done on the live site after the deploy; component tests cover the card, the quote and the admin screens                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS    | Drawn videos rendered end to end by the worker under production limits: 15 s in 32 s, 60 s in 74 s                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | Specs: Free gets one short drawn video a month, filmed video is paid, vendor tools are off on Free, settings need the admin permission                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Component tests only; checked live with L04                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | The owner listens to the voices and watches the first videos after the deploy                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Every decision of 2026-12-24 is in docs/02-business-product; longer videos made of several scenes stay switched off until tried live                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | 20 percent margin in auth-service only; no price row means refused; never above the accepted quote; 765 credit tests                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS    | Related tests of live, routing, connector and research importers pass; new database changes only add                                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Content check without an off switch before any charge or vendor call; upload entry guard 77 of 77; storyboards are checked data, never code                                                             |
| L13  | Performance and accessibility                                           | PASS    | Hostile inputs stay bounded; renders fit the worker memory limit                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | Completeness tests pass for 13 languages; 12 of them were not read by a native speaker                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | ADR-329, rule 78, three skills, settings reference, service guides, architecture and business docs; GitHub checks are read by the landing                                                               |

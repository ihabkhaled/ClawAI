# QA evidence - docs audit of 27 to 30 December

Batch: docs-audit-27-to-30-december
Date: 2026-12-30
Commits: the commit that adds this file
Verdict: PARTIAL

## Audit: commits on main since 2026-12-27 (parent repository)

| Change                                                                                                                                                            | Already had                                              | Missing                                       | Written                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------- | -------------------------------------- |
| 28 Dec watchdog: outcome, block accounts, query, timeline, ownership (`708ae720b7` `eb4ea38d1b` `a870e37d5c` `36c9f496ea` `696e712910` `3c76ee8d5e` `58f94cdbbe`) | guides, ADR, QA                                          | requirements; one lesson                      | REQ-WATCH-001, 002; pitfall            |
| 28 Dec auth attack block (`e26b71f0e1` `b0962bb4dc` `56b80c5f76`)                                                                                                 | ADR-233, guides, QA                                      | lesson (code left out of a commit)            | pitfall                                |
| 28 Dec own-work pass, own backup (`849119d4e1` `86c5bc3c6b` `f0b7a8970e` `cf9030b2de` `e8761df84e` `b3f2348746`)                                                  | ADR-332, runbook, guides                                 | requirement                                   | REQ-WATCH-003                          |
| 28-29 Dec log evidence, cat mark (`e2571f8648` `57578951e7` `3af8bbd457` `9e32a2e718` `9f0201bf82`)                                                               | ADR-333, guides                                          | port map, env reference, lessons, requirement | all added                              |
| 28-29 Dec chat runs (`d39669f0a3` `81d60ffce2` `91e3de0b45` `1e9d93d727`)                                                                                         | guide, ADR, QA                                           | lesson                                        | pitfall                                |
| 29 Dec request helper (`616f76fe86` `811184dc97`)                                                                                                                 | guide, settings doc, QA                                  | ADR, skill, requirement, lesson               | ADR-334, skill, REQ-AGENT-007, pitfall |
| 29 Dec speed modes (`855f705bb2` `7a20cdddcd`)                                                                                                                    | routing docs, settings doc, QA                           | ADR, requirement                              | ADR-335, REQ-ROUTE-002                 |
| 29 Dec run history (`0afc70a0e9` `61e6cf455a`)                                                                                                                    | guide, parity map, layout doc                            | nothing                                       | none                                   |
| 29 Dec marketing page (`85d51a7f18` `5f9e57551a`)                                                                                                                 | flagship list, media notes, QA                           | nothing                                       | none                                   |
| 28 Dec entitlements retry (`cda85f6a5c`)                                                                                                                          | package README, QA                                       | nothing                                       | none                                   |
| 28 Dec dependency bumps (`31ce006296` `a5ca3bdc54` `ece8bd6fd9` `f36d559d20` `eeb7a28348` `f1d2fb6d04` `4fea58f6ce`)                                              | no `Docs:` line (rule 63 derives it for pins)            | no living doc names the old versions          | none                                   |
| Release commits and the submodule pin (`b7f8ec5ffc` and `chore(release)`)                                                                                         | `Docs: none` with reason                                 | nothing                                       | none                                   |
| 30 Dec commits that landed during the audit (`9775fa7834` `a1342e38f4`)                                                                                           | layout doc, frontend notes, QA; `Docs: none` with reason | nothing                                       | none                                   |
| Owner decisions of 29 and 30 Dec (no commit)                                                                                                                      | not recorded in this repository                          | requirements, pending list                    | REQ-AGENT-005 to 010, backlog file     |

Rules: no new rule. No order or lesson here has a mechanism that a rule could name and that does not exist already.
The routing and chat commits had their service guides; their claims were not all re-verified line by line.
Pending work: [backlog](../14-risk-debt/coding-agent-harness-backlog-2026-12-30.md).

Added on the owner's order: the always-on line in every instruction file (`CLAUDE.md`, generated `AGENTS.md`, agent
definitions, rule and skill indexes, context routers, a new Copilot instruction file) and a `knowledge:verify` guard.

## Lanes

| Lane | What                                   | Status         | Evidence or reason                                                                              |
| ---- | -------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests             | PASS           | node --test tools/**tests**/akinator-notice.test.mjs (the new guard)                            |
| L02  | Typecheck, lint and build              | PASS           | npm run knowledge:build and knowledge:verify; no workspace source changed                       |
| L03  | Manual API test                        | NOT_APPLICABLE | no behaviour changed                                                                            |
| L04  | Manual browser test                    | NOT_APPLICABLE | no screen changed                                                                               |
| L05  | Automation e2e                         | NOT_APPLICABLE | no flow changed                                                                                 |
| L06  | RBAC across roles and plan tiers       | NOT_APPLICABLE | no permission changed                                                                           |
| L07  | Device matrix                          | NOT_APPLICABLE | no layout changed                                                                               |
| L08  | UAT                                    | NOT_RUN        | the owner has not read it yet                                                                   |
| L09  | Product verification                   | PASS           | owner asked for an audit, missing docs and pending work; table above                            |
| L10  | Business verification                  | NOT_APPLICABLE | no money, limit or public claim changed                                                         |
| L11  | Regression                             | NOT_APPLICABLE | no code changed                                                                                 |
| L12  | Security                               | PASS           | akinator_sensitive.py guard on the new files; no credential, account or incident detail written |
| L13  | Performance and accessibility          | NOT_APPLICABLE | no code changed                                                                                 |
| L14  | i18n                                   | NOT_APPLICABLE | no user-facing string changed                                                                   |
| L15  | Docs, knowledge delta and GitHub gates | NOT_RUN        | GitHub checks are read after the push                                                           |

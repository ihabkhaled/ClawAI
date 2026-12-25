# QA evidence - approval-card-identifiers

Batch: approval-card-identifiers
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run --config tmp-x6.vitest.config.mjs --maxWorkers=2` (temporary config without the SWC plugin, removed after; `src/modules/{runtime,consent-requests}`) exit 0: 23 files, 438 tests. The repo config did not start: Windows Application Control blocks the SWC binary |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `npm run typecheck` exit 0, `npx oxlint --type-aware src/modules/runtime` exit 0, `prettier --check` exit 0 in claw-plugin-service; the build was not run (SWC binary blocked on this PC), CI runs it                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the local claw-plugin-service container is paused and was left paused; no production access for this task                                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | same: no running local stack                                                                                                                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec run: no running local stack                                                                                                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | the change alters which argument values the preview shows; no route, role or plan rule changes                                                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI file changed; the card renders the string it already rendered                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the card was not seen with a real Jira call; needs a deploy or a running stack                                                                                                                                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | spec "shows the Jira identifiers a person needs to approve a call": SCRUM-4, scrum-12, a numeric project id, SCRUM and a cloudId UUID come back unchanged (part of the 438 above)                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public copy changes                                                                                                                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 438 runtime and consent-requests tests above, including the existing redaction and consent specs                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | spec "keeps a secret hidden under a field named key, or under an identifier name": nine values all `[redacted]`. `npm run security:check` exit 0: 7 PASS, 0 FAIL, 0 SKIPPED. Tested at the function both entry points call, not over HTTP (see L03)                                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one map lookup and an anchored, bounded pattern per argument; no UI change                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing string added                                                                                                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-plugin.md updated; nothing committed or pushed, so no GitHub gate to read                                                                                                                                                                                            |

## Findings

- Fixed: the approval card preview showed `issueIdOrKey` (name contains `key`) and `cloudId` (UUID, long-token rule) as `[redacted]`. Shown now by exact name plus value shape; every other rule is unchanged. The audit row preview uses the same function.
- Accepted: a secret that is put under one of the five names and has exactly that shape would show.

## Open gaps

L02 build and L15: CI and whoever lands the change. L03, L04, L05, L08: the lead, after deploy, by asking for a Jira issue and reading the card.

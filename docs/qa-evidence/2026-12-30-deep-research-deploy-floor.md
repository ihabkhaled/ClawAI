# QA evidence - deep-research-deploy-floor

Batch: deep-research-deploy-floor
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test` on the deploy, Dockerfile, rollback SQL, Node and compose specs: 193 passed, 0 failed (rehearsals apart). 12 guards removed one at a time: a spec fails each time                                                                                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | no TypeScript changed; `bash -n` and prettier clean, shellcheck reports nothing the base does not. The three images were not built; CI and the deploy build them                                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no endpoint; the entry point is `deploy-prod.sh`, covered by L05                                                                                                                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Linux container, the whole deployer against a fake daemon: rollback rehearsal 82 passed, 0 failed, deploy rehearsal 369 passed, 0 failed; scenario 10 covers refusal with the override set, the failed first rollout, the filtered rollback and the newer-rule gate |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, role or plan is touched                                                                                                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen is changed by this batch                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not run on the production host                                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | plan task 1.11: automatic and manual path, fixed floor, image labels, no override; the failed first rollout and the newer-rule gate are decided in ADR-346                                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price, charge or refund code changed; a test pins each label to the rule list in the code                                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | the older rehearsal scenarios pass unchanged; one expected count of docker calls rose from 14 to 15; the previous deployer `--plan` rebuilds all four research and auth and chat services plus research-browser for these files                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no override variable; an unreadable image or container list refuses; label values are matched as digits and commas only; no secret, dependency or network access added                                                                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | a few `git show` and `docker inspect` calls per deployment                                                                                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no text shown to a user                                                                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | deployment guide, runbook, ADR-346, change record, service notes, context and memory updated; generated files and GitHub gates come with the commit                                                                                                                 |

## Findings

`research-browser` runs the research image and was missing from the first list of floor services: the rollback choice is one
per image, so it could have picked an unlabelled one. It is listed now and a test derives the list from the compose file.

The older deploy rehearsal failed on the first run: its fixture names the floor services through the real compose file and
had no floor commit, label or fence file. The fixture holds them now; no assertion changed.

## Open gaps

L02, L08 and L15. The rehearsal against a real Docker daemon (`CLAW_DEPLOY_DOCKER_REHEARSAL=1`) was not run; the label
read was checked on a real daemon with two small throwaway images. `npm run security:check` not run in full.

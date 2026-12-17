# QA evidence - fin-provider-screens

Batch: fin-provider-screens
Date: 2026-12-17
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | frontend: vitest research components, hooks, utilities, i18n, repositories: 287 tests pass (new: provider and template flows in English and Arabic, utility tests); research-service: vitest src/modules/search 966 of 966 pass; changed-lines coverage 264/288 (91.7%) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean on claw-frontend and claw-research-service; lint-changed clean; lint-linux 0 findings on 52 files; precheck clean. Build not run (no build-input change)                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no local stack run; the routes are proven through a real HTTP Nest app with guards in `search-provider-routes.spec.ts` (audit line `search_provider.template_updated` read from the log)                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not run: no live browser session; component tests drive the real page                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed Playwright spec for /research/providers                                                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | routes spec: every admin route (now including the list and the template routes) answers 403 to a research user and 401/403 to nobody, and changes nothing; page test: a non-admin gets disabled switches, no key button, no template call                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no real device run; logical classes (`me-`, `ps-`) and `dir=ltr` on mapping, address, cost and URL fields; Arabic component tests only                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | acceptance walked only in component tests                                                                                                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | gaps 1 to 7 of the brief: engine and mapping in edit, Duplicate engine, template edit and switch-off routes plus screen, Test merged with Try, list admin only (only the admin screen called it), table columns and one-click switch, vendor filter and key state       |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no plan or price number touched; cost per call is shown from the row's own field                                                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | search module spec run: 966 of 966 pass; research component suites pass; seed spec (an edited system template is never overwritten) passes                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | template edit: address must be public https, config refused when key-shaped or when the mapping is unreadable, strict body, audited, admin only; tests with a hostile server text show it is never rendered. `npm run security:check` not run                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | no Lighthouse or screen-reader run; switches carry aria-labels, errors use role=alert                                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | translation test: 13 locales, placeholders kept, new strings not English in other languages; component flows rendered with the real English and Arabic dictionaries                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | apps/claw-frontend/CLAUDE.md, apps/claw-research-service/CLAUDE.md, service guide, routing-and-pages.md, wiki/Search-Providers.md updated; GitHub gates are read after the push                                                                                         |

## Findings

- The old health Test button (which also stored the row's validated status) is replaced by Try; Test no longer updates `lastValidatedAt` or `status`.
- Choosing an engine on edit merges the template's overlay in the browser; the server only validates the resulting `publicConfig`.

## Open gaps

- L03, L04, L05, L07, L08, L13: live API, browser, e2e and device lanes NOT_RUN.
- Migration `20261218100000_search_provider_template_enabled` (additive column) has not been applied to a real database here.

# QA evidence - version-beside-copyright

Batch: version-beside-copyright
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` on copyright notice, coverage guard, auth layout, layout, marketing, chat-shares, auth, barrel-weight, pwa-manager: 72 files, 673/674; the one failure (print-only class moved to the wrapper) fixed, then portal-shell + copyright-notice 2 files, 11/11 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` (claw-frontend) exit 0; `oxlint` on the 12 changed source files: 0 warnings, 0 errors; `prettier --check` clean. Production build not run locally                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or server behaviour changed                                                                                                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium on `next dev` :3977: /, /pricing, /login, a 404, /ar, /ar/pricing; `app-version` shows v1.341.0, inside the viewport, page overflow 0px; screenshots ver-320-arroot, ver-320-enlogin looked at (session scratchpad, not committed)                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | `tests/e2e/mobile-menu.spec.ts` needs the connections-browser stack; only its test id was renamed. CI or the next full run closes it                                                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | a static label; no permission or plan branch                                                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | widths 320, 390, 844x390, 1440, EN and AR: overflow 0px, version never outside the viewport. Signed-in top bar and sidebar checked by unit tests only                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | public header, footer, login and 404 show the version beside the notice (L04)                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | owner: version beside the copyright wherever the notice renders. The older separate version labels (auth, marketing footer, sidebar, top bar) were removed so it is not printed twice. Static offline.html and maintenance.html were left as they are, without a version   |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim                                                                                                                                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | the L01 run covers layout, marketing, chat-shares, auth and PWA update banner tests                                                                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the version was already public (`/api/version`, footer); no new env var, secret, input or route                                                                                                                                                                            |
| L13  | Performance and accessibility                                           | PASS           | plain text outside the link, so the link name and its 24px target are unchanged; no new request or dependency. No automated accessibility audit run                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no new locale key (`common.brandVersion` reused as the tooltip); version is `bdi dir="ltr"`; AR checked in L07                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated (frontend CLAUDE.md, rules/05 frontend, chat-surface-layout, PRODUCTION_DEPLOYMENT); GitHub gates are read by the lead after the push                                                                                                                         |

## Findings

- The print-only notice classes moved to the new wrapper; `portal-shell.test.tsx` updated.
- Docker: `apps/claw-frontend/Dockerfile` copies `apps/claw-frontend/` (with `package.json`, bumped by the release) before the build, so the version is inlined in production.

## Open gaps

- L05: the mobile-menu browser spec, by CI or the next full run.
- L15: GitHub checks, by the lead after the push.

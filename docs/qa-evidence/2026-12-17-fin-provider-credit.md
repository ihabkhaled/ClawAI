# QA evidence - fin-provider-credit

Batch: fin-provider-credit
Date: 2026-12-17
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest research-service search, vendor-read, tunable-settings, deep-research, governance: 118 files passed, 1713 tests passed, 42 skipped (existing skips). Frontend registry-setting-text guard: 378 passed.                                      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit research-service: exit 0 (after prisma generate). Type-aware lint runs in the Linux lint script, see the report.                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack and no vendor key on this machine; each vendor answer is tested with its documented status and body.                                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI change; the setting appears on the generic settings page (text guard passed).                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec for this slice.                                                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route added or changed; clear-credit stays admin only (search-provider-routes.spec.ts unchanged and passing).                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | This slice changed no screen; the provider screens are in fin-provider-screens.                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Not walked in a browser; unit proof only.                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Each of the five gaps has a test: search-adapters-out-of-credit.spec.ts, search-provider-credit-recheck.spec.ts, vendor-read.service.spec.ts, search-template-fixtures.spec.ts, news-links.spec.ts.                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | The recheck interval is a registry setting (research.search.creditRecheckMinutes, default 360, 0 off); the vendor answers are quoted from each vendor's public documentation in provider-out-of-credit.utility.ts. Ollama's 402 is not documented. |
| L11  | Regression (neighbouring features still work)                           | PASS           | search-adapters-request-pin.spec.ts and the serpapi characterization spec pass unchanged: working rows send the same bytes.                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No vendor text reaches an error (spec: "never puts any of the vendor reply into the error"); bodyCode and bodyShape are strict and refuse expressions and reserved names (schema spec). npm run security:check was not run on this machine.        |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | The body is read only for a status that can mean out of credit; the recheck is one call per marked row per interval.                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | New setting text in 13 languages; registry-setting-text-guard.test.ts 378 passed.                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Docs updated: research CLAUDE.md, service guide, skill add-a-search-provider, ADR-308 note. GitHub gates are for the lead.                                                                                                                         |

## Findings

Serpent News reply is { results: { articles } }, not articles. DataForSEO is expressible after two small mapping fields. A template already in the database is never overwritten by the seed, so the production correction of Serpent News is a data fix (sibling slice).

## Open gaps

No live call to any vendor (no keys here). SerpAPI's recheck spends one search when its quota is back. Ollama web's 402 as out-of-credit is unverified.

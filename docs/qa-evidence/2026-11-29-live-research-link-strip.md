# QA evidence - live-research-link-strip

Batch: live-research-link-strip
Date: 2026-11-29
Commits: the two fix(live) security commits that add and update this record
Verdict: DONE

Commit security review (MEDIUM): web excerpts were part of the text the link check compared against, so a link
planted in a researched page could reach a card; the PDF renderer turns bare links clickable.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New adapter spec with a hostile title, host and snippet; keyword spec drops link and markup terms; `vitest src/modules/processing src/common` 27 files / 219 tests                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | live typecheck exit 0; root eslint `--max-warnings 0` on every changed TS file; hooks build the workspace                                                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `live-context-export.mjs` 7/7 after the change; the Markdown export holds 0 `http(s)://` or `www.` strings                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen change; the same card renderer shows the same plain text                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-context-export.mjs` run (committed)                                                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan change; text sanitising only                                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The real run still produced the context card with cited sources, and all three exports                                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Sources keep their names without `www.`; the card and citations are unchanged otherwise (68 keywords, cited facts)                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy change                                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | The same adapter feeds the summary search (`SEARCH_ONLY`) spec and the report managers' specs, all green                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The finding itself: links and markup are removed at the single entry point for web text, so no downstream "source had it" check can admit them; `npm run security:check` run before commit |
| L13  | Performance and accessibility                                           | PASS           | Two linear regex passes per excerpt                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Live workspace note updated; GitHub alerts 0 open via security:check                                                                                                                       |

## Second review round (same day)

Two more MEDIUM findings on the first fix: the pattern's word boundary let `_https://` and `1https://` through,
and one removal pass could leave a new link. Fixed and extended to e-mail addresses (the PDF renderer links them).

- Tests written first, 4 of 6 red, including a 1.8 s run on a 100,000-character non-link (the old pattern was
  quadratic). After: live 100 files / 960 tests, typecheck 0, root eslint 0 warnings.
- `live-context-export.mjs` 7/7; the Markdown export holds 0 URL, `www.` or e-mail strings.
- Checked the real parser (markdown-it 15.0.3): bare domains are not linked, so the PDF needs no change.

## Findings

1. Planted web links could pass the link check and become clickable in exports. Fixed at the web-text entry point.

## Open gaps

- Production proof needs the deploy.

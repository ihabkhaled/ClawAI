# QA evidence - research-hostile-pages

Batch: research-hostile-pages
Date: 2026-11-29
Commits: the fix(research) commit that adds this record
Verdict: DONE

Found by a regex scan from the coding-agent session, confirmed here through the real extraction path.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Failing first (page extraction 4 of 11, then 4 of 7 at 400 KB; parsers 13 of 14), then green: hostile-page-extraction 13, hostile-parsers 14, scan parity 5 (4,000 random pages against the old patterns), link test. `npx vitest run` in claw-research-service: 104 files, 1199 passed                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-research-service `tsc --noEmit` exit 0; root eslint `--max-warnings 0` on changed files exit 0 (three old warnings fixed); prettier clean                                                                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | POST /research/fetch for python.org and MDN pages: HTTP 200, 4,719 and 32,000 chars. Log: `fetch.served kind=HTTP_PLAIN tier=10 host=www.python.org` and `host=developer.mozilla.org`                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | Server-side page parsing only; no screen or response shape changed                                                                                                                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | In the running container with the built code, 2 MB hostile pages: brackets 7 ms, script tags 60 ms, meta tags 41 ms, nested blocks 28 ms, anchors 90 ms                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan change                                                                                                                                                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No user interface change                                                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Reading real pages through the app API returns their text and titles as before                                                                                                                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Edge cases decided: pages nested past 128 levels or with over 100,000 tags keep their plain text without the article reader; links over 8,192 characters are dropped                                                                                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, quota or user-facing copy change                                                                                                                                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | Old and new code on 11 real pages (Wikipedia English and Arabic, MDN, BBC, GitHub, arXiv, python.org, a 404 page, RSS, Atom, a 14,906-entry sitemap): title, text, links, metadata, article reading, four scrapers, feed and sitemap results identical; only a hidden `data-mw-original-href` is no longer read as a link |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Fixes a remote denial of service: any fetched page could stall the single-threaded service. Tested through the real extraction path in the container. `npm run security:check`: 7 PASS, 0 FAIL                                                                                                                            |
| L13  | Performance and accessibility                                           | PASS           | Before: 5,000 nested tags 132 s then a crash; 400 KB of unfinished meta tags 13 s; scrapers 38 s on 400 KB. After: each hostile case under 1 s in tests and 7 to 90 ms at 2 MB in the container                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No string change                                                                                                                                                                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | rules/08 item 7, claw-research-service CLAUDE.md, research service guide, change note; security:check reads code-scanning, Dependabot and secret alerts: 0 open                                                                                                                                                           |

## Findings

1. Tag, script, title, meta, link, feed, sitemap, scraper and safety patterns rescanned the page from
   every unclosed opening tag (fixed with forward-only scans).
2. The article reader was far worse than any pattern on deeply nested pages (fixed with limits).
3. The link reader took a `data-…-href` attribute over the real link (fixed).

## Open gaps

- The same pattern family appears in chat, threads, live and audit code, mostly on text the user or a
  model wrote; triaged next, in a separate change.
- Search-engine result pages (DuckDuckGo, Bing) are still read with their old patterns: the engines
  escape page text, so an attacker cannot leave tags open there.
- Production proof needs the deploy.

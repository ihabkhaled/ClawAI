# QA evidence - ollama-search-key-and-security-txt

Batch: ollama-search-key-and-security-txt
Date: 2026-11-29
Commits: the fix(research) commit that adds this record
Verdict: DONE

Two follow-ups: the keyless "Ollama Web" search provider uses the Ollama connector's existing
key, and the site publishes `/.well-known/security.txt`.

Production check before the change (read-only, no key printed), from inside the research
container: the provider row has no secret; the same web-search call without a key answered 401;
with the connector's key it answered 200 with 3 results.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Tests written first and seen failing. research-service 100 files / 1158 tests passed (new: key client and credential specs); frontend security-txt spec 2/2                                                                                                                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | research typecheck, build and `eslint --max-warnings=0` on changed files exit 0; frontend typecheck exit 0 and eslint on changed files exit 0                                                                                                                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `scripts/qa/live-ollama-search-key.mjs` 4/4 (5 results, all from ollama.com); research log shows `GET https://connector-service:4003/api/v1/internal/connectors/config?provider=OLLAMA ok status=200` and no fallback warning. `curl https://claw.local/.well-known/security.txt` returned 200 with the four fields |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the new page is plain text, checked with curl                                                                                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-ollama-search-key.mjs` is committed here and was run (4/4)                                                                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan code changed; provider admin routes are unchanged                                                                                                                                                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | An admin search through the Ollama provider returns Ollama results with no key typed anywhere; a researcher opening security.txt gets the contact page link                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner: the key is already on production. Confirmed on production and used; a provider with its own key keeps it; a custom or local address never borrows; connector outage means keyless as before                                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | `WEB_SEARCH` unit counting unchanged (one per adapter call). Searches now use the owner's Ollama account instead of being refused and scraped                                                                                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full research suite passes; other provider kinds borrow nothing (spec); existing search, cache and Google specs pass                                                                                                                                                                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Key sent only to ollama.com over https (four hostile base URLs tested), adapter keeps `redirect: 'error'`, scraping fallbacks send no Authorization, client spec asserts the key is never logged; `npm run security:check` 7 PASS 0 FAIL                                                                            |
| L13  | Performance and accessibility                                           | PASS           | One internal call per 60 s per replica, 3 s timeout, never blocks on failure                                                                                                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-visible string                                                                                                                                                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Research service guide and workspace notes, discovery doc, environment-variables doc, change note                                                                                                                                                                                                                   |

## Findings

1. Production research searches through "Ollama Web" were unsigned and refused (401), so results
   came from scraping fallbacks that often get withheld. Fixed by borrowing the connector key.

## Open gaps

- Production proof of the new code needs the deploy: run the admin provider test after it ships.

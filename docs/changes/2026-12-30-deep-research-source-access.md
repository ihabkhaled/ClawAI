# 2026-12-30: deep research source access

Before: a large Deep research job found 426 sources, tried 100 (its page cap), read 90 and reported
hundreds as "could not be opened". 326 of them had never been tried. Search providers already returned
long page text for many links; a chat research run used it, a Deep research job threw it away. Brave was
wired to web search only, and its row had no key and no price.

After:

| What                  | Change                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------- |
| "Could not be opened" | tried and failed only; links nobody tried are listed as search snippets                       |
| Brave                 | LLM Context (passages per page), token budgets as settings, price 5000 micro-USD per request  |
| Ollama web search     | its page text is handed on                                                                    |
| Deep research         | provider page text counts as a read, at no page of the job's budget, where a fetch is allowed |

Live settings on claw-ai.co, changed the same day through the admin API (not by code): the Brave row got
its key and was enabled, and `unitCosts.search.BRAVE` was set to 5000. The live code asked Brave's web
search until this change shipped.

Not changed, on purpose: robots.txt and domain policy, page caps, `maxPagesPerSite`, the platform read
switches, and other providers' rows.

Still limited: Reddit, X, LinkedIn, Facebook, Instagram and Quora refuse our fetcher in robots.txt. Their
content reaches a report only as a search excerpt or through a paid platform read that an admin switches on.

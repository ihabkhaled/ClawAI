# QA evidence - crawl4ai-ipv4-first

Batch: crawl4ai-ipv4-first
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | node --test crawl4ai-ipv4-first, egress-isolation-network, crawl4ai-api-token: 30 pass, 0 fail. Before the compose change the two mount tests failed                                                                                                                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | oxlint on the new test file: no warning; prettier check ok. No typed or built workspace touched                                                                                                                                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | throwaway containers, image 0.9.6 by digest, internal isolated network, real scraper-egress with a public resolver: without gai.conf POST /crawl gave net::ERR_TUNNEL_CONNECTION_FAILED on wikipedia and python.org and success on github; with it all three success 200                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | scripts/qa/egress-isolation-proof.mjs needs the whole dev stack, not started                                                                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan gate touched                                                                                                                                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the release: fetch one dual-stack page through crawl4ai on production                                                                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | IPv4-only and dual-stack sites open. IPv6-only sites still do not, as before: no IPv6 way out                                                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim                                                                                                                                                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 30 tests of L01; compose config of the dev files renders with the read-only mount. Other sidecars unchanged                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | refused (400 URL blocked) with the file mounted: loopback, the egress address, 169.254.169.254, ::1, localtest.me. resolve_and_pin blocks a name with a public IPv4 and a private IPv6, and public plus 10.x. It pins once, so rebinding cover is unchanged. security:check: 7 PASS, 0 FAIL |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | a resolver order; no screen                                                                                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docker guide, research guide, sidecar runbook and known pitfalls updated; GitHub gates are read by the lead after the push                                                                                                                                                                  |

## Findings

- On production, crawl4ai failed every dual-stack site tried (5 of 5): its internal network has no route, so glibc put
  IPv6 first and the sidecar pinned it. Fixed by `infra/crawl4ai/gai.conf`. Not an image upgrade fault: the pinning code
  is the same in 0.9.4.

## Open gaps

- L05: not run. L08: the live check after the release. L15: lead, after the push.

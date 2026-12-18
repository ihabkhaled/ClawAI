# Deep research catalogue, second vantage point (dr-catalog-cleanup)

Date: 2026-12-18. Vantage 1: a home connection in Egypt (the 2026-12-17 and 2026-12-18 waves). **Vantage 2: the production host**, over `ssh`, read-only.
What ran on the host: `dig` (apex and `www.` at 1.1.1.1 and 8.8.8.8), one `robots.txt` GET and one home-page GET per domain, bot name `ClawAI-ResearchBot/1.0`,
at most 4 domains at once, 15 s timeouts, up to 5 redirects, no file written, no service, container or setting touched, nothing printed that is secret.
The script is `scripts/qa/deep-research-catalog/prod-host-probe.sh`. Methods: M1 only (DNS, robots, home page). M2 to M5 were not run from the host.
robots.txt: a `Disallow: /` for `*` or `ClawAI-ResearchBot` stops the home GET (outcome ROBOTS_DISALLOW, the site is alive).

## 1. What was probed from the production host

| Group                                                                             | Domains | Read OK (200 or 3xx, title) | Alive, blocked (401, 403, 429, 503, challenge) | Alive, HTTP error (404, 410, 500) | Robots disallow | Unreachable (timeout, reset, DNS SERVFAIL) | Parked, for sale or hijacked | No DNS at all |
| --------------------------------------------------------------------------------- | ------- | --------------------------- | ---------------------------------------------- | --------------------------------- | --------------- | ------------------------------------------ | ---------------------------- | ------------- |
| A: the 48 DEAD rows of the 2026-12-18 wave (home: timeout, reset, DNS)            | 48      | 47                          | 1                                              | 0                                 | 0               | 0                                          | 0                            | 0             |
| A: the 38 BLOCKED rows of the same wave (home: challenge, 403, robots)            | 38      | 19                          | 12                                             | 3                                 | 4               | 0                                          | 0                            | 0             |
| B: the 892 doubtful seed rows (home: 630 blocked, 237 unreachable, 25 HTTP error) | 892     | 427                         | 384                                            | 15                                | 3               | 62                                         | 8 (inside the other columns) | 1             |

976 unique domains (2 are in both A and B). Home against production: of the 48 DEAD rows, 47 answered normally from the host, so those were the home connection's timeouts, as the DNS check of 2026-12-18 had said.
Of the 892 doubtful rows, 427 are readable and 384 answer but refuse a bot (Cloudflare challenge, 403, 429); both are alive, and both stay enabled. 62 do not answer from the host either (timeouts, resets, TLS), 20 of them with a DNS SERVFAIL at both resolvers: a broken delegation is not NXDOMAIN, so they stay enabled and doubtful.

## 2. Switched off (9 rows, `catalog-seed-switched-off.constants.ts`)

Rule: apex and `www.` NXDOMAIN at two DNS services, or a page that is parked, for sale, hijacked or a gambling page, seen at both vantage points where the home connection could reach it.
All 9 were in group B (none of the 48 DEAD and none of the 38 BLOCKED rows qualified).

| Domain               | Country | Reason        | Evidence (host and home)                                                                      |
| -------------------- | ------- | ------------- | --------------------------------------------------------------------------------------------- |
| laindustria.pe       | PE      | NOT_RESOLVING | apex and www NXDOMAIN at 1.1.1.1 and 8.8.8.8 from the host and from home                      |
| hornafrik.com        | SO      | FOR_SALE      | redirects to a domain-sale listing (hugedomains.com) from the host and from home              |
| theantdaily.com      | MY      | FOR_SALE      | same, hugedomains.com                                                                         |
| wasafi.com           | TZ      | FOR_SALE      | same, hugedomains.com                                                                         |
| jambonews.com        | KE      | FOR_SALE      | redirects to domains.atom.com, a sale listing, from both                                      |
| freedomnewspaper.com | GM      | HIJACKED      | redirects to an unrelated site (trainingnetworknow.com, 404) from both                        |
| tvri.co.id           | ID      | HIJACKED      | redirects to an unrelated shop (glowbygretchen.com) from both                                 |
| nordsudjournal.com   | CI      | PARKED        | registrar placeholder title "NameBright - Coming Soon" over http from home, and from the host |
| kooapp.com           | ZZ      | PARKED        | Wix "ConnectYourDomain Error" 404 from both; the network closed in 2024, the name has no site |

Kept after a look: dailysun.com ("Coming Soon", a page under construction is not parked), carzone.ie (title says "for sale" for cars, a live shop), cnnphilippines.com (Fastly "unknown domain" 500; not NXDOMAIN, not parked, left enabled and noted), 20 SERVFAIL names (listed above), tpa.ao (bot check page), olx.* (one family, redirect to olx.com).
Seed switch-off list: 36 to 45 names (24 no address, 21 parked, for sale, hijacked or gambling).

## 3. Countries under 10 domains (16 countries, now all at 10 or more)

65 new domains in `catalog-seed-countries-wave-4.constants.ts` (34 lines). Candidates came from the Wikidata official-website property (P856, by country: ministries, parliaments, central banks, statistics offices, universities, broadcasters) and one web search for the news outlets of the smallest states. 134 candidate hosts were probed; each added one answered 200 with a readable title that names the outlet, from the host, or from home for 8 ( assembly, bos, stats and cipo .gov.vc, uneswa.ac.sz, odemocratagb.com, parlamento.gw, presidencia.gw).

| Country | Before | Added | Now | Added domains                                                                                                     |
| ------- | ------ | ----- | --- | ----------------------------------------------------------------------------------------------------------------- |
| GW      | 5      | 5     | 10  | odemocratagb.com, jornalnopintcha.gw, rispito.com, parlamento.gw, presidencia.gw                                  |
| VC      | 5      | 5     | 10  | svgcc.vc, assembly.gov.vc, bos.gov.vc, stats.gov.vc, cipo.gov.vc                                                  |
| DJ      | 5      | 6     | 11  | rtd.dj, banque-centrale.dj, ccd.dj, diplomatie.gouv.dj, instad.dj, univ.edu.dj                                    |
| KM      | 5      | 6     | 11  | ortc.km, banque-comores.km, beit-salam.km, inseed.km, anacm-comores.com, midocean.edu.km                          |
| DM      | 6      | 4     | 10  | dominica.gov.dm, electoraloffice.gov.dm, houseofassembly.gov.dm, iugrad.edu.dm                                    |
| TL      | 6      | 7     | 13  | rttlep.tl, timornews.tl, timor-leste.gov.tl, parlamento.tl, presidenciarepublica.tl, bancocentral.tl, untl.edu.tl |
| SZ      | 7      | 3     | 10  | centralbank.org.sz, esccom.org.sz, uneswa.ac.sz                                                                   |
| ST      | 7      | 3     | 10  | bcstp.st, ine.st, ulstp.st                                                                                        |
| LC      | 7      | 4     | 11  | parliament.govt.lc, stats.gov.lc, nemo.gov.lc, met.gov.lc                                                         |
| SM      | 7      | 5     | 12  | unirsm.sm, consigliograndeegenerale.sm, iss.sm, turismo.sm, esteri.sm                                             |
| AG      | 8      | 4     | 12  | ab.gov.ag, abbs.gov.ag, foreignaffairs.gov.ag, nods.gov.ag                                                        |
| BN      | 8      | 3     | 11  | ubd.edu.bn, jpm.gov.bn, dbp.gov.bn                                                                                |
| NR      | 8      | 3     | 11  | radionauru.nr, nauru.gov.nr, cenpac.net.nr                                                                        |
| SC      | 9      | 3     | 12  | unisey.ac.sc, cbs.sc, nbs.gov.sc                                                                                  |
| GQ      | 9      | 1     | 10  | ahoraeg.com                                                                                                       |
| KI      | 9      | 3     | 12  | nso.gov.ki, president.gov.ki, mcic.gov.ki                                                                         |

Counts are unique seed domains per country code (a site of several countries counts for each). Counting without the switched-off rows gives the same numbers, except TL 12 (suaratimorlorosae.com is switched off). Types: OFFICIAL, ACADEMIC, NEWS, OTHER (the .nr registry); languages from the page; no ownership label. Seed total 7,116 to 7,181 unique domains.

Rejected candidates (probed, not added): ceiba-guinea-ecuatorial.org (redirects to an adult site), guineaecuatorial.net (taken over by a gambling page), governo.gw (web server default page), 15 names with no DNS answer (for example cso.gov.sz, eswatini.gov.sz, undil.tl, antil.tl, inege.gq, radiosolmansi.org, swazimedia.co.sz, statistics.gov.dm, daic.dm, ambd.gov.bn), and about 20 that did not answer from the host or from home (gov.vc, nemo.gov.vc, assemblee-nationale.dj, presidence.dj, univ-comores.km, bissaudigital.com, gov.sz and others).
One non-country row noticed: MO now counts 8 without its two switched-off rows (it had 10 before); it is not in the list of 16.

## 4. Not done

1. M2 to M5 not run from the host; the verdicts here are M1 (DNS, robots, one home page).
2. The 384 + 12 refusing rows are alive but their real verdict (BLOCKED, with the reason) is still the home one; no import of these verdicts into the database was done.
3. Home-page redirects to a different registered domain (for example alittihad.ae to aletihad.ae) were left as seeded.

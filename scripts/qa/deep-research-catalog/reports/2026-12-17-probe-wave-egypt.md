# Deep research catalogue, first probe wave (dr-probe-wave)

Date: 2026-12-17. Vantage: **a home connection in Egypt** (one machine, one address). The production server may see different results: blocks by country or hosting range, and 403s on datacentre addresses are not measured here. Rerun from the server before trusting any BLOCKED row.

Tool: the catalogue probe harness (`scripts/qa/deep-research-catalog`, polite pacing, bot name `ClawAI-ResearchBot/1.0`, robots.txt obeyed, no logins, cookies, captcha solving, proxies or paid calls). Methods run: M1, M3, M4. **M2 (the product fetch route) and M5 (`site:` search) were not run.** Snapshot: the dr-catalog seed of 2026-12-17, 3,602 domains, 198 countries (205 country codes counting regional buckets). No page text is stored; only verdicts, routes, status codes and numbers.

## 1. Result in short

1. 3602 domains probed, **2480 readable (69%)**: 2128 live, 221 feed, 131 API.
2. Not readable: 633 blocked, 309 dead, 180 metadata only. The harness has no "parked" verdict; parked or empty domains show up as dead (`nothing_readable`) or metadata only.
3. Re-probe of 1158 failures a few hours later: 36 became readable ("bad moment", 3%), 626 stayed blocked, 304 stayed dead, 192 changed to another failure. So failures are mostly stable, not flaky.
4. Rate limiting was rare: 53 answers of 429 in about 51,000 requests (pass 1: 14 of 13,329; thin re-probe: 7 of 6,372; pass 2: 12 of 26,121; failure re-probe: 20 of 5,165). The higher share in the re-probe is expected, it asked hosts that already refused us. Each 429 stopped that host for the run.
5. 5 sites need a bigger body cap, not a replacement (`body_over_size_cap`): viu.tv, irishtimes.com, deccanherald.com, sueddeutsche.de, lrt.lt.

### Harness bug found and fixed during the wave

The first pass (1,237 domains) read only 38% because the text extractor dropped real page text (`<head` matched `<header>`, whole pages inside one `<form>`, only the biggest `<article>` used). It was fixed in the harness (reviewed final version), and the 412 thin pass-1 rows and all of pass 2 were probed with the fix. Pass-1 rows for sites that were not thin (readable, blocked, dead) were probed with the old extractor; their verdicts do not depend on it except through the re-probe, which used the final version for every non-readable site.

## 2. By site type

| Type      | Probed | Readable | Share |
| --------- | ------ | -------- | ----- |
| news      | 2966   | 2154     | 73%   |
| other     | 181    | 75       | 41%   |
| forum     | 127    | 62       | 49%   |
| academic  | 100    | 76       | 76%   |
| official  | 81     | 41       | 51%   |
| video     | 52     | 23       | 44%   |
| social    | 44     | 15       | 34%   |
| blog      | 35     | 19       | 54%   |
| reference | 16     | 15       | 94%   |

Social, video and official sites read worst; news best. The seed is 82% news, so non-news types are thin samples.

## 3. By route (readable sites)

| Route       | Sites |
| ----------- | ----- |
| M4:crawl    | 2236  |
| M1:plain    | 2233  |
| M3:rss      | 1347  |
| M3:wp-rest  | 407   |
| M3:json-ld  | 305   |
| M3:atom     | 43    |
| M3:lemmy    | 1     |
| M3:atproto  | 1     |
| M3:peertube | 1     |

A site can have several routes. Best class per site: live 2128, feed 221, API 131.

## 4. Top failure reasons (final verdict, not readable)

| Verdict:reason                        | Sites |
| ------------------------------------- | ----- |
| BLOCKED:host_blocked                  | 264   |
| BLOCKED:challenge_page                | 193   |
| METADATA_ONLY:preview_or_listing_only | 98    |
| DEAD:timeout                          | 96    |
| METADATA_ONLY:one_url_readable        | 82    |
| BLOCKED:robots_disallowed             | 82    |
| BLOCKED:forbidden                     | 37    |
| DEAD:enotfound                        | 36    |
| DEAD:err_tls_cert_altname_invalid     | 33    |
| BLOCKED:robots_unreachable            | 31    |
| DEAD:nothing_readable                 | 27    |
| DEAD:econnreset                       | 25    |
| DEAD:eai_again                        | 19    |
| DEAD:cert_has_expired                 | 14    |

`host_blocked` is an HTTP 403 on the home page; `challenge_page` is a bot-check page (not solved). Both may differ from a server address.

## 5. Countries under the target

Definitions used here (the plan has no per-site number, so these are mine): **under target** = fewer than 8 readable domains, or readable share under 60%. The plan also wants 35-65 domains per country; **172 of 205 codes are under 35 seeded domains** (that is a catalogue-size gap, listed in section 6).

75 codes have fewer than 8 readable domains; 47 have a share under 60%.

| Code | Country                  | Readable / probed | Blocked | Dead | Metadata only |
| ---- | ------------------------ | ----------------- | ------- | ---- | ------------- |
| GD   | Grenada                  | 1/1               | 0       | 0    | 0             |
| DJ   | Djibouti                 | 1/2               | 0       | 1    | 0             |
| MC   | Monaco                   | 1/2               | 0       | 1    | 0             |
| DM   | Dominica                 | 1/1               | 0       | 0    | 0             |
| SZ   | Eswatini                 | 1/3               | 0       | 2    | 0             |
| VC   | St. Vincent & Grenadines | 2/2               | 0       | 0    | 0             |
| KM   | Comoros                  | 2/2               | 0       | 0    | 0             |
| KN   | St. Kitts & Nevis        | 2/3               | 0       | 1    | 0             |
| LS   | Lesotho                  | 2/4               | 0       | 2    | 0             |
| SC   | Seychelles               | 2/4               | 1       | 1    | 0             |
| TT   | Trinidad & Tobago        | 2/7               | 3       | 1    | 1             |
| YE   | Yemen                    | 2/5               | 2       | 1    | 0             |
| BW   | Botswana                 | 2/8               | 1       | 4    | 1             |
| MT   | Malta                    | 2/9               | 3       | 3    | 1             |
| XK   | (bucket XK)              | 2/10              | 7       | 1    | 0             |
| LC   | St. Lucia                | 3/3               | 0       | 0    | 0             |
| SM   | San Marino               | 3/3               | 0       | 0    | 0             |
| GQ   | Equatorial Guinea        | 3/4               | 0       | 0    | 1             |
| GW   | Guinea-Bissau            | 3/4               | 0       | 0    | 1             |
| ST   | São Tomé & Príncipe      | 3/4               | 0       | 0    | 1             |
| MG   | Madagascar               | 3/4               | 0       | 1    | 0             |
| SS   | South Sudan              | 3/4               | 0       | 1    | 0             |
| MR   | Mauritania               | 3/4               | 0       | 1    | 0             |
| ER   | Eritrea                  | 3/5               | 0       | 2    | 0             |
| JM   | Jamaica                  | 3/5               | 0       | 0    | 2             |
| BN   | Brunei                   | 3/5               | 2       | 0    | 0             |
| LI   | Liechtenstein            | 3/6               | 0       | 3    | 0             |
| QA   | Qatar                    | 3/8               | 1       | 4    | 0             |
| XF   | (bucket XF)              | 4/7               | 2       | 0    | 1             |
| BI   | Burundi                  | 4/4               | 0       | 0    | 0             |
| BT   | Bhutan                   | 4/4               | 0       | 0    | 0             |
| BB   | Barbados                 | 4/6               | 1       | 1    | 0             |
| LA   | Laos                     | 4/5               | 0       | 1    | 0             |
| AD   | Andorra                  | 4/5               | 1       | 0    | 0             |
| BS   | Bahamas                  | 4/6               | 0       | 1    | 1             |
| OM   | Oman                     | 4/6               | 1       | 1    | 0             |
| MO   | Macao SAR China          | 4/9               | 0       | 4    | 1             |
| SD   | Sudan                    | 5/10              | 3       | 2    | 0             |
| AG   | Antigua & Barbuda        | 5/5               | 0       | 0    | 0             |
| SR   | Suriname                 | 5/6               | 1       | 0    | 0             |
| MV   | Maldives                 | 5/6               | 1       | 0    | 0             |
| TL   | Timor-Leste              | 5/6               | 0       | 0    | 1             |
| KI   | Kiribati                 | 5/7               | 0       | 2    | 0             |
| NR   | Nauru                    | 5/7               | 0       | 2    | 0             |
| BH   | Bahrain                  | 5/8               | 2       | 1    | 0             |
| KW   | Kuwait                   | 5/8               | 0       | 1    | 2             |
| NI   | Nicaragua                | 5/9               | 1       | 3    | 0             |
| PS   | Palestinian Territories  | 5/11              | 5       | 1    | 0             |
| CV   | Cape Verde               | 6/7               | 0       | 0    | 1             |
| XA   | (bucket XA)              | 6/13              | 2       | 4    | 1             |
| XE   | (bucket XE)              | 6/9               | 1       | 1    | 1             |
| KP   | North Korea              | 6/12              | 2       | 4    | 0             |
| FM   | Micronesia               | 6/8               | 0       | 2    | 0             |
| MH   | Marshall Islands         | 6/8               | 0       | 2    | 0             |
| PW   | Palau                    | 6/8               | 0       | 2    | 0             |
| TV   | Tuvalu                   | 6/8               | 0       | 2    | 0             |
| VU   | Vanuatu                  | 6/9               | 1       | 2    | 0             |
| BZ   | Belize                   | 6/9               | 0       | 2    | 1             |
| SV   | El Salvador              | 6/11              | 2       | 2    | 1             |
| TJ   | Tajikistan               | 6/10              | 0       | 2    | 2             |
| JO   | Jordan                   | 6/11              | 4       | 1    | 0             |
| SA   | Saudi Arabia             | 6/14              | 2       | 2    | 4             |
| XS   | (bucket XS)              | 7/8               | 0       | 1    | 0             |
| MW   | Malawi                   | 7/7               | 0       | 0    | 0             |
| FJ   | Fiji                     | 7/13              | 1       | 4    | 1             |
| TO   | Tonga                    | 7/9               | 0       | 2    | 0             |
| WS   | Samoa                    | 7/9               | 0       | 2    | 0             |
| LY   | Libya                    | 7/8               | 0       | 1    | 0             |
| NA   | Namibia                  | 7/10              | 2       | 0    | 1             |
| GY   | Guyana                   | 7/10              | 2       | 1    | 0             |
| PR   | Puerto Rico              | 7/11              | 2       | 0    | 2             |
| LU   | Luxembourg               | 7/12              | 3       | 0    | 2             |
| SY   | Syria                    | 7/12              | 3       | 2    | 0             |
| ZM   | Zambia                   | 7/13              | 1       | 4    | 1             |
| DZ   | Algeria                  | 7/14              | 4       | 2    | 1             |

Many of these have fewer than 8 seeded domains, so the probe cannot reach 8 readable there; they need new domains, not a fix.

## 6. Replacement candidates

I did not search for new domains (no search method was run). The rows to replace are the dead and blocked ones in the countries above. Lists with every domain: `2026-12-17-probe-wave-dead-and-blocked.txt` (one line per domain: verdict, reason, countries).

- **Correction after the probe:** 10 of the 36 `enotfound` rows are live outlets: aljazeera.net, kuna.net.kw, diario.elmundo.sv, aps.dz, almanassa.net, tasnimnews.com, aa.com.tr, nhk.or.jp, pts.org.tw and webtretho.com. The home resolver failed them, or only the `www.` name has an address; two independent DNS-over-HTTPS services (apex and `www.`) answer for them. Their rows are marked `LIVE_AT_DNS` in the dead list, so the real dead count is 299, and 23 of the 36 are NXDOMAIN at both services for apex and www. A name is dead only then. The harness now tries `www.` once when the apex has no address.
- **Replace first (dead on both tries):** 299 domains (309 as first counted). Typical causes: no DNS record (`enotfound`), TLS certificate for another name, timeout, connection reset. Check each by hand once; many are renamed or moved to another domain.
- **Keep as BLOCKED, not replaced:** 633 domains answer 403, a bot-check page or robots.txt disallow. They are real sites that refuse this reader; they stay in the catalogue with the reason and should be rechecked from the production server.
- **Countries with fewer than 8 seeded domains** (need new domains): GD 1, DM 1, VC 2, DJ 2, MC 2, KM 2, SZ 3, KN 3, LC 3, SM 3, GQ 4, GW 4, ST 4, BI 4, LS 4, MG 4, SC 4, SS 4, BT 4, MR 4, ER 5, AG 5, JM 5, BN 5, LA 5, AD 5, YE 5, BB 6, BS 6, SR 6, MV 6, TL 6, LI 6, OM 6, CV 7, XF 7, TT 7, MW 7, KI 7, NR 7.

## 7. Every country

| Code | Country                  | Seeded | Readable / probed | Share |
| ---- | ------------------------ | ------ | ----------------- | ----- |
| AD   | Andorra                  | 5      | 4/5               | 80%   |
| AE   | United Arab Emirates     | 12     | 10/12             | 83%   |
| AF   | Afghanistan              | 12     | 8/12              | 67%   |
| AG   | Antigua & Barbuda        | 5      | 5/5               | 100%  |
| AL   | Albania                  | 19     | 14/19             | 74%   |
| AM   | Armenia                  | 20     | 17/20             | 85%   |
| AO   | Angola                   | 15     | 8/15              | 53%   |
| AR   | Argentina                | 34     | 26/34             | 76%   |
| AT   | Austria                  | 37     | 29/37             | 78%   |
| AU   | Australia                | 42     | 24/42             | 57%   |
| AZ   | Azerbaijan               | 25     | 17/25             | 68%   |
| BA   | Bosnia & Herzegovina     | 20     | 13/20             | 65%   |
| BB   | Barbados                 | 6      | 4/6               | 67%   |
| BD   | Bangladesh               | 34     | 18/34             | 53%   |
| BE   | Belgium                  | 34     | 22/34             | 65%   |
| BF   | Burkina Faso             | 15     | 12/15             | 80%   |
| BG   | Bulgaria                 | 35     | 27/35             | 77%   |
| BH   | Bahrain                  | 8      | 5/8               | 63%   |
| BI   | Burundi                  | 4      | 4/4               | 100%  |
| BJ   | Benin                    | 13     | 10/13             | 77%   |
| BN   | Brunei                   | 5      | 3/5               | 60%   |
| BO   | Bolivia                  | 19     | 12/19             | 63%   |
| BR   | Brazil                   | 48     | 35/48             | 73%   |
| BS   | Bahamas                  | 6      | 4/6               | 67%   |
| BT   | Bhutan                   | 4      | 4/4               | 100%  |
| BW   | Botswana                 | 8      | 2/8               | 25%   |
| BY   | Belarus                  | 24     | 11/24             | 46%   |
| BZ   | Belize                   | 9      | 6/9               | 67%   |
| CA   | Canada                   | 36     | 29/36             | 81%   |
| CD   | Congo - Kinshasa         | 19     | 14/19             | 74%   |
| CF   | Central African Republic | 10     | 8/10              | 80%   |
| CG   | Congo - Brazzaville      | 11     | 9/11              | 82%   |
| CH   | Switzerland              | 37     | 25/37             | 68%   |
| CI   | Côte d’Ivoire            | 19     | 12/19             | 63%   |
| CL   | Chile                    | 34     | 25/34             | 74%   |
| CM   | Cameroon                 | 18     | 12/18             | 67%   |
| CN   | China                    | 50     | 22/50             | 44%   |
| CO   | Colombia                 | 35     | 32/35             | 91%   |
| CR   | Costa Rica               | 12     | 10/12             | 83%   |
| CU   | Cuba                     | 21     | 11/21             | 52%   |
| CV   | Cape Verde               | 7      | 6/7               | 86%   |
| CY   | Cyprus                   | 21     | 13/21             | 62%   |
| CZ   | Czechia                  | 37     | 29/37             | 78%   |
| DE   | Germany                  | 53     | 43/53             | 81%   |
| DJ   | Djibouti                 | 2      | 1/2               | 50%   |
| DK   | Denmark                  | 33     | 23/33             | 70%   |
| DM   | Dominica                 | 1      | 1/1               | 100%  |
| DO   | Dominican Republic       | 16     | 12/16             | 75%   |
| DZ   | Algeria                  | 14     | 7/14              | 50%   |
| EC   | Ecuador                  | 25     | 18/25             | 72%   |
| EE   | Estonia                  | 22     | 14/22             | 64%   |
| EG   | Egypt                    | 17     | 12/17             | 71%   |
| ER   | Eritrea                  | 5      | 3/5               | 60%   |
| ES   | Spain                    | 44     | 33/44             | 75%   |
| ET   | Ethiopia                 | 19     | 14/19             | 74%   |
| FI   | Finland                  | 34     | 28/34             | 82%   |
| FJ   | Fiji                     | 13     | 7/13              | 54%   |
| FM   | Micronesia               | 8      | 6/8               | 75%   |
| FR   | France                   | 49     | 37/49             | 76%   |
| GA   | Gabon                    | 11     | 9/11              | 82%   |
| GB   | United Kingdom           | 47     | 30/47             | 64%   |
| GD   | Grenada                  | 1      | 1/1               | 100%  |
| GE   | Georgia                  | 25     | 13/25             | 52%   |
| GH   | Ghana                    | 29     | 21/29             | 72%   |
| GM   | Gambia                   | 11     | 9/11              | 82%   |
| GN   | Guinea                   | 15     | 12/15             | 80%   |
| GQ   | Equatorial Guinea        | 4      | 3/4               | 75%   |
| GR   | Greece                   | 36     | 27/36             | 75%   |
| GT   | Guatemala                | 23     | 12/23             | 52%   |
| GW   | Guinea-Bissau            | 4      | 3/4               | 75%   |
| GY   | Guyana                   | 10     | 7/10              | 70%   |
| HK   | Hong Kong SAR China      | 27     | 16/27             | 59%   |
| HN   | Honduras                 | 14     | 12/14             | 86%   |
| HR   | Croatia                  | 26     | 23/26             | 88%   |
| HT   | Haiti                    | 13     | 8/13              | 62%   |
| HU   | Hungary                  | 34     | 25/34             | 74%   |
| ID   | Indonesia                | 14     | 10/14             | 71%   |
| IE   | Ireland                  | 35     | 19/35             | 54%   |
| IL   | Israel                   | 21     | 10/21             | 48%   |
| IN   | India                    | 38     | 26/38             | 68%   |
| IQ   | Iraq                     | 14     | 11/14             | 79%   |
| IR   | Iran                     | 22     | 19/22             | 86%   |
| IS   | Iceland                  | 29     | 23/29             | 79%   |
| IT   | Italy                    | 44     | 35/44             | 80%   |
| JM   | Jamaica                  | 5      | 3/5               | 60%   |
| JO   | Jordan                   | 11     | 6/11              | 55%   |
| JP   | Japan                    | 37     | 27/37             | 73%   |
| KE   | Kenya                    | 29     | 21/29             | 72%   |
| KG   | Kyrgyzstan               | 15     | 12/15             | 80%   |
| KH   | Cambodia                 | 18     | 12/18             | 67%   |
| KI   | Kiribati                 | 7      | 5/7               | 71%   |
| KM   | Comoros                  | 2      | 2/2               | 100%  |
| KN   | St. Kitts & Nevis        | 3      | 2/3               | 67%   |
| KP   | North Korea              | 12     | 6/12              | 50%   |
| KR   | South Korea              | 49     | 29/49             | 59%   |
| KW   | Kuwait                   | 8      | 5/8               | 63%   |
| KZ   | Kazakhstan               | 24     | 21/24             | 88%   |
| LA   | Laos                     | 5      | 4/5               | 80%   |
| LB   | Lebanon                  | 18     | 8/18              | 44%   |
| LC   | St. Lucia                | 3      | 3/3               | 100%  |
| LI   | Liechtenstein            | 6      | 3/6               | 50%   |
| LK   | Sri Lanka                | 31     | 23/31             | 74%   |
| LR   | Liberia                  | 11     | 8/11              | 73%   |
| LS   | Lesotho                  | 4      | 2/4               | 50%   |
| LT   | Lithuania                | 21     | 9/21              | 43%   |
| LU   | Luxembourg               | 12     | 7/12              | 58%   |
| LV   | Latvia                   | 27     | 17/27             | 63%   |
| LY   | Libya                    | 8      | 7/8               | 88%   |
| MA   | Morocco                  | 18     | 12/18             | 67%   |
| MC   | Monaco                   | 2      | 1/2               | 50%   |
| MD   | Moldova                  | 19     | 15/19             | 79%   |
| ME   | Montenegro               | 13     | 11/13             | 85%   |
| MG   | Madagascar               | 4      | 3/4               | 75%   |
| MH   | Marshall Islands         | 8      | 6/8               | 75%   |
| MK   | North Macedonia          | 22     | 16/22             | 73%   |
| ML   | Mali                     | 15     | 11/15             | 73%   |
| MM   | Myanmar (Burma)          | 14     | 9/14              | 64%   |
| MN   | Mongolia                 | 15     | 11/15             | 73%   |
| MO   | Macao SAR China          | 9      | 4/9               | 44%   |
| MR   | Mauritania               | 4      | 3/4               | 75%   |
| MT   | Malta                    | 9      | 2/9               | 22%   |
| MU   | Mauritius                | 9      | 9/9               | 100%  |
| MV   | Maldives                 | 6      | 5/6               | 83%   |
| MW   | Malawi                   | 7      | 7/7               | 100%  |
| MX   | Mexico                   | 33     | 22/33             | 67%   |
| MY   | Malaysia                 | 34     | 24/34             | 71%   |
| MZ   | Mozambique               | 15     | 9/15              | 60%   |
| NA   | Namibia                  | 10     | 7/10              | 70%   |
| NE   | Niger                    | 12     | 10/12             | 83%   |
| NG   | Nigeria                  | 39     | 28/39             | 72%   |
| NI   | Nicaragua                | 9      | 5/9               | 56%   |
| NL   | Netherlands              | 35     | 28/35             | 80%   |
| NO   | Norway                   | 34     | 31/34             | 91%   |
| NP   | Nepal                    | 23     | 18/23             | 78%   |
| NR   | Nauru                    | 7      | 5/7               | 71%   |
| NZ   | New Zealand              | 20     | 16/20             | 80%   |
| OM   | Oman                     | 6      | 4/6               | 67%   |
| PA   | Panama                   | 12     | 8/12              | 67%   |
| PE   | Peru                     | 31     | 25/31             | 81%   |
| PG   | Papua New Guinea         | 11     | 8/11              | 73%   |
| PH   | Philippines              | 35     | 19/35             | 54%   |
| PK   | Pakistan                 | 26     | 23/26             | 88%   |
| PL   | Poland                   | 48     | 35/48             | 73%   |
| PR   | Puerto Rico              | 11     | 7/11              | 64%   |
| PS   | Palestinian Territories  | 11     | 5/11              | 45%   |
| PT   | Portugal                 | 37     | 23/37             | 62%   |
| PW   | Palau                    | 8      | 6/8               | 75%   |
| PY   | Paraguay                 | 13     | 11/13             | 85%   |
| QA   | Qatar                    | 8      | 3/8               | 38%   |
| RO   | Romania                  | 37     | 29/37             | 78%   |
| RS   | Serbia                   | 33     | 29/33             | 88%   |
| RU   | Russia                   | 44     | 32/44             | 73%   |
| RW   | Rwanda                   | 13     | 9/13              | 69%   |
| SA   | Saudi Arabia             | 14     | 6/14              | 43%   |
| SB   | Solomon Islands          | 10     | 8/10              | 80%   |
| SC   | Seychelles               | 4      | 2/4               | 50%   |
| SD   | Sudan                    | 10     | 5/10              | 50%   |
| SE   | Sweden                   | 36     | 30/36             | 83%   |
| SG   | Singapore                | 23     | 18/23             | 78%   |
| SI   | Slovenia                 | 20     | 19/20             | 95%   |
| SK   | Slovakia                 | 29     | 21/29             | 72%   |
| SL   | Sierra Leone             | 11     | 8/11              | 73%   |
| SM   | San Marino               | 3      | 3/3               | 100%  |
| SN   | Senegal                  | 32     | 22/32             | 69%   |
| SO   | Somalia                  | 13     | 9/13              | 69%   |
| SR   | Suriname                 | 6      | 5/6               | 83%   |
| SS   | South Sudan              | 4      | 3/4               | 75%   |
| ST   | São Tomé & Príncipe      | 4      | 3/4               | 75%   |
| SV   | El Salvador              | 11     | 6/11              | 55%   |
| SY   | Syria                    | 12     | 7/12              | 58%   |
| SZ   | Eswatini                 | 3      | 1/3               | 33%   |
| TD   | Chad                     | 10     | 8/10              | 80%   |
| TG   | Togo                     | 12     | 10/12             | 83%   |
| TH   | Thailand                 | 36     | 21/36             | 58%   |
| TJ   | Tajikistan               | 10     | 6/10              | 60%   |
| TL   | Timor-Leste              | 6      | 5/6               | 83%   |
| TM   | Turkmenistan             | 9      | 8/9               | 89%   |
| TN   | Tunisia                  | 16     | 11/16             | 69%   |
| TO   | Tonga                    | 9      | 7/9               | 78%   |
| TR   | Türkiye                  | 26     | 19/26             | 73%   |
| TT   | Trinidad & Tobago        | 7      | 2/7               | 29%   |
| TV   | Tuvalu                   | 8      | 6/8               | 75%   |
| TW   | Taiwan                   | 33     | 21/33             | 64%   |
| TZ   | Tanzania                 | 21     | 9/21              | 43%   |
| UA   | Ukraine                  | 39     | 31/39             | 79%   |
| UG   | Uganda                   | 20     | 12/20             | 60%   |
| US   | United States            | 36     | 19/36             | 53%   |
| UY   | Uruguay                  | 15     | 9/15              | 60%   |
| UZ   | Uzbekistan               | 15     | 11/15             | 73%   |
| VC   | St. Vincent & Grenadines | 2      | 2/2               | 100%  |
| VE   | Venezuela                | 29     | 22/29             | 76%   |
| VN   | Vietnam                  | 37     | 29/37             | 78%   |
| VU   | Vanuatu                  | 9      | 6/9               | 67%   |
| WS   | Samoa                    | 9      | 7/9               | 78%   |
| XA   | (bucket XA)              | 13     | 6/13              | 46%   |
| XE   | (bucket XE)              | 9      | 6/9               | 67%   |
| XF   | (bucket XF)              | 7      | 4/7               | 57%   |
| XK   | (bucket XK)              | 10     | 2/10              | 20%   |
| XM   | (bucket XM)              | 11     | 9/11              | 82%   |
| XS   | (bucket XS)              | 8      | 7/8               | 88%   |
| YE   | Yemen                    | 5      | 2/5               | 40%   |
| ZA   | South Africa             | 36     | 27/36             | 75%   |
| ZM   | Zambia                   | 13     | 7/13              | 54%   |
| ZW   | Zimbabwe                 | 17     | 10/17             | 59%   |
| ZZ   | (bucket ZZ)              | 119    | 46/119            | 39%   |

## 8. Not done

- M2 and M5 not run; no production-server vantage; no browser or manual checks (M6, M7); robots.txt and bot-check blocks are recorded, never worked around.
- One re-probe only. The "blocked vs bad moment" split is from two looks a few hours apart.

## 9. Files

- `2026-12-17-probe-wave.rows.jsonl` (13 MB, kept by the owner outside the repository): final rows, one run, the winning probe for each site, in the form `scripts/qa/deep-research-catalog-import.mjs` reads (dry run: 3602 sites in 19 calls). About 13 MB.
- `2026-12-17-probe-wave-dead-and-blocked.txt`.

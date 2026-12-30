# Five bugs found while filming, and Astra price rows

Date: 2026-12-30. Commit: `e737bf1a24`. Price detail:
[GPT-6 Astra rows](2026-12-30-gpt6-astra-row-completion.md). Evidence:
[QA record](../qa-evidence/2026-12-30-video-bug-fixes.md).

| Before                                                                 | After                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------- |
| A live run that failed kept the free minutes                           | It gives them back; paid charges stay             |
| A costlier model could be substituted while a cheaper one was named    | Only when nothing cheaper is named                |
| "On screen" cards were not translated and the wait did not expire      | Translated, and the wait expires                  |
| Deep research said "no report" while still running                     | It does not                                       |
| Off-subject site hits stayed, newspapers were labelled official        | Dropped, and no longer labelled official          |
| HTML entities and "(continued)" headings showed in reports             | Decoded and joined                                |
| Three Astra price rows had no cache-write rate and no long-prompt tier | Completed; one model moved from STANDARD to ULTRA |

Not proven: the manual API, browser and UAT lanes need the deployed build. The free-minutes bug was not reproduced on
the filmed video. An intermittent provider failure seen once has no known cause.

# 2026-12-31 - Deep research review fixes (wave 3)

## What and why

A review of the three deep research changes of the day found defects. Fixed here:

1. A job that searched more than 40 languages ended with no report: chat refused the evidence list. The limit is
   now 200 and a bad list no longer rejects the evidence.
2. A chosen language was dropped when the model added a region or script tag (`zh-Hans`, `pt-BR`, `en-US`). Tags
   now match by primary language.
3. After the price switch the billing page lost the Deep research line: payment now passes both plan fields on.
4. "Also stated by" could be printed for sources with different figures.
5. A source could be labelled primary from its query tag instead of its address.
6. A page could imitate the new source marks; they are now removed from page text.
7. A searched language could be reported as not searched because of letter case.

8. A later security review found that words in a host name (`stats.example.com`) still earned the primary mark.
   Only the curated host table and government or academic suffixes grant it now.

## Not fixed

- "All languages" planning can outlast the worker lease with a slow planner model (up to 5 planner calls in a row).
- The source agreement mark is still a word match.

## Operations

No migration, setting, environment variable or new text. Chat, research and payment are rebuilt.

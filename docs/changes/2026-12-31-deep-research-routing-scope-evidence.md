# Deep research: routing, language and date scope, new-site stop rule, primary and agreeing sources

Date: 2026-12-31. Services: research-service, chat-service, web.

## Before

- Every search went to every engine row.
- The planner picked the languages; the person could not.
- No date range reached any engine.
- Saturation looked only at new links; follow-up rounds ran whether or not the last one helped.
- A source was marked only when it copied another.

## Now

- Adaptive routing (`research.deepRouting.*`, off by default): after a sample, each search goes to the rows that paid
  off most for this job plus one other in turn; if none answers, the rest are asked.
- The start page has a collapsed Advanced part: research languages (automatic, report language only, chosen, all
  supported) and source dates. Each asked language gets one native first search from the planner model; one without
  is reported as not searched. No price changes.
- Automatic dates: an event older than a year gets no window, a recent one starts a month before it, otherwise the
  planner's recency. Brave, Google through SerpAPI, Tavily and Exa receive the window; dated hits outside a window
  the person set are dropped.
- Saturation also applies after `research.deepStop.maxQueriesWithoutNewSite` searches with no new website (40).
  A follow-up round needs the last one to have added a website, a conflicting figure or a better covered
  sub-question (`research.deepStop.minNewSitesPerRound`).
- The writer is told which sources are official or academic records, which other sites state the same and which give
  other figures. The source list says the first two. All of it is decided in code from addresses and notes.

## Why

Depth where it pays, the person's choice of languages and dates, and no money spent on rounds that add nothing.

## Rollback

Revert the commit. No schema change. Jobs keep the extra keys in their plan state; older code ignores them.

## Left open

Chat, Compare and the labs start with automatic scope. Agreement is found only between notes in one language, by
shared words. SearXNG, Ollama and generic rows get no date filter; academic and social rounds are not filtered. No
live call checked the vendors' date parameters. No native reader for the new words.

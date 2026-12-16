# Deeper web research, every width an admin setting (2026-12-16)

1. **What.** Owner chose "Aggressive": more results from each provider (Google SerpAPI, Ollama web, Exa, Firecrawl), more pages read, more queries.
2. **Why.** Audit: modes asked 8/8/6 results (extract fewer than search), the merged list was cut to 8 even with four providers, 8 pages read, Exa and
   Firecrawl answered one query once, Exa and Firecrawl page text was thrown away, SerpAPI `answer_box` and `related_questions` ignored, and nearly every number was a hard-coded constant.
3. **Now.** 39 research-service keys and 2 chat keys (rule 76), seeded with the new defaults: merge cap 16, results per provider 10 (1 to 25, extract >= search),
   pages 12 / 2 per host / concurrency 6 / phase 30 s, run deadline 52 s (max 53.5 s), paid expansion 2 per run, Exa text 4000 chars, provider content on,
   SerpAPI extra rows 5, depth and Google tables. List: `apps/claw-research-service/CLAUDE.md`.
4. **Cost.** Up to about 3x paid calls per research turn (approved). Turn `paidExpansionMaxPerRun`, the results keys or `useProviderContent` down to cut it.
5. **Safety unchanged.** Same SSRF guards, robots and domain policy, and scans. Provider page text is used only when policy and robots allow that URL.
6. **Not done.** `RESEARCH_DEFAULT_SEARCH_DEPTH` in chat stays a constant (its readers are in another change); SerpAPI related questions are not yet follow-up queries;
   a stored governance `levelBudgets` row that differs from the old defaults still overrides the new depth page counts (reset it in Admin Research levels).
7. **Measure.** `scripts/qa/research-depth-measure.mjs` (local or dev only; refuses claw-ai.co).
8. **Rollback.** `DELETE` a key to return its default, or set it to the old value (8/8/6 results, 8 pages, 8 merged cap, paid expansion 0).

/** How an engine pages: by result offset, by page number, or not at all (SerpApi hands a token we do not use). */
export type SerpApiPagingStyle = 'OFFSET' | 'PAGE' | 'NONE';

/**
 * One SerpApi engine, as its public documentation describes it. A parameter an engine does not know is
 * `null` and is never sent to it (Google's `num`, `hl`, `gl` and `start` would only waste or break a call).
 */
export type SerpApiEngineSpec = {
  /** The engine's own name for the query parameter (`publicConfig.queryParam` overrides it). */
  queryParam: string;
  /** Key of the result list in the reply. */
  resultsKey: string;
  /** Key of each result's text and of its date; null when the engine has none. */
  snippetKey: string;
  dateKey: string | null;
  /** The results-per-call parameter and its documented ceiling (null ceiling: sent as asked). */
  count: { param: string; max: number | null } | null;
  paging: { style: SerpApiPagingStyle; param: string; firstValue: number };
  countryParam: string | null;
  languageParam: string | null;
  /** Google's own spellings of a few language codes (`zh` is `zh-cn`) apply to the Google engines only. */
  languageAliases: boolean;
  /** The answer box and related questions are a Google feature. */
  googleExtras: boolean;
};

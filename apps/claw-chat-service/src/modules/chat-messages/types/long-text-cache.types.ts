/** What a `LongTextCache` reports about itself: for tests and metrics, never for decisions. */
export type LongTextCacheStats = {
  computed: number;
  reused: number;
  entries: number;
  resultChars: number;
};

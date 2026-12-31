# 2026-12-31 - Every paid search vendor is capped per day, and keys stay out of logs

- New setting `research.search.paidProviderDailyCallCap`, 5000 calls per vendor per day (before: SerpAPI only).
- Without the Redis counter every paid vendor is left out.
- Provider failure logs carry the error name and a fixed sentence, so a malformed key cannot be quoted.

No migration or env var. Not counted: connection tests, the admin provider test, platform reads.

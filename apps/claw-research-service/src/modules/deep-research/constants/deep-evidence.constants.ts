/** invariant(wire): vendors that sell one engine's index under their own address. */
export const DEEP_JOB_ORIGIN_HOSTS: ReadonlyArray<readonly [string, string]> = [
  ['serper.dev', 'google'],
  ['dataforseo.com', 'google'],
  ['search.brave.com', 'brave'],
];

/** invariant(math): words in one compared run of text. */
export const DEEP_COPY_SHINGLE_WORDS = 8;

/** invariant(math): one run in this many is kept, so thousands of pages stay small in memory. */
export const DEEP_COPY_SAMPLE_EVERY = 8;

/** invariant(math): a text with fewer kept runs is too short to be called a copy. */
export const DEEP_COPY_MIN_SAMPLES = 10;

// invariant(wire): the furthest a real publication date can be ahead of this clock, for time zones.
export const PUBLISHED_AHEAD_MAX_MS = 172_800_000;

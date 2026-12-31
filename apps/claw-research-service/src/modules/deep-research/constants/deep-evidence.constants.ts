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

/** Words two notes must share before they count as the same claim. */
export const DEEP_AGREEMENT_MIN_SHARED = 4; // invariant(math): fewer shared words is only a shared topic
export const DEEP_AGREEMENT_MAX_SOURCES = 300; // invariant(security): bounds the pairwise comparison of web text
/** Marks kept per source for the writer. */
export const DEEP_AGREEMENT_MAX_MARKS = 5; // invariant(math): a few witnesses say it all

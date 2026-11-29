/**
 * The JWT shape the memory pre-filter masks (`jwt` in memory-sensitivity.constants.ts), read by
 * `findJwtSpans` instead of a regex. The shape is the one the regex
 * `/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g` matched: `eyJ` at a word
 * boundary, three base64url runs (`[A-Za-z0-9_-]`) of at least ten characters after the prefix,
 * split by single dots, ending at a word boundary.
 *
 * The regex retried every `eyJ` inside one long run and rescanned the run each time: 250,000
 * characters of `eyJ-` (the memory content cap) blocked the event loop for seconds on every create
 * and update (2026-11-29 ReDoS triage, fixNow). The scanner reads each run a bounded number of times.
 */
export const JWT_PREFIX = 'eyJ';

/** Characters each run must carry after the prefix (the regex's `{10,}`). */
export const JWT_SEGMENT_MIN_CHARS = 10;

/** `.`, the only separator between the three runs. */
export const JWT_SEGMENT_SEPARATOR_CODE = 0x2e;

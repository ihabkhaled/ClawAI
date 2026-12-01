/**
 * Quoted passages checked against their cited source (ADR-243, research-service
 * `POST /internal/research/citations/verify`). An older research-service has no route: then nothing is checked.
 */

export const CITATION_VERIFY_PATH = '/api/v1/internal/research/citations/verify';
export const CITATION_VERIFY_TIMEOUT_MS = 15_000;
/** The route's own limits. */
export const CITATION_VERIFY_MAX_PER_REQUEST = 50;
export const CITATION_QUOTE_MAX_CHARS = 600;
/** Shorter quoted runs are names and titles, not passages: this long, and (in spaced scripts) this many words. */
export const CITATION_QUOTE_MIN_CHARS = 25;
export const CITATION_QUOTE_MIN_WORDS = 5;
export const CITATION_QUOTE_MAX_PER_DRAFT = 20;
/** Quotes named in the revision brief and the owner's step. */
export const CITATION_QUOTE_REPORTED_MAX = 5;

export const CITATION_QUOTE_STATUS_VERIFIED = 'VERIFIED';
export const CITATION_QUOTE_STATUS_NOT_FOUND = 'QUOTE_NOT_FOUND';

/** The round goes back to the authors: a quote is not in the source it cites. */
export const CITATION_QUOTE_NOT_FOUND_CODE = 'CITATION_QUOTE_NOT_FOUND';
/** Last round: the draft goes to the owner, who is told which quotes could not be found. */
export const CITATION_QUOTE_UNVERIFIED_CODE = 'CITATION_QUOTE_UNVERIFIED';

export const CITATION_QUOTE_BRIEF =
  'These quoted passages were not found in the sources they cite. For each one, quote the source word for word in its own language, or rewrite it as your own words without quotation marks. The passages:';

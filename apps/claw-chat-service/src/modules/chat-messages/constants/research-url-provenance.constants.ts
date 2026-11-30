/** Addresses read out of one text for the provenance check: far above any real message or result list. */
export const RESEARCH_PROVENANCE_MAX_URLS_PER_TEXT = 500;

/** A host may not start right after one of these: the middle of a longer name, or an email address. */
export const RESEARCH_HOST_BOUNDARY_BEFORE = /[a-z0-9.@_/-]/u;

/** A host may not end right before one of these: it is the start of a longer name. */
export const RESEARCH_HOST_BOUNDARY_AFTER = /[a-z0-9@_-]/u;

export const RESEARCH_HOST_LABEL_START = /[a-z0-9]/u;

/** "next.js" and its like are library names, never a site the user typed. */
export const RESEARCH_HOST_LIBRARY_SUFFIX = '.js';

export const RESEARCH_WWW_PREFIX = 'www.';

/** Punctuation a sentence or a markdown link leaves on the end of an address; both sides of a check drop it. */
export const RESEARCH_ADDRESS_TRAILING_CHARS: ReadonlySet<string> = new Set([
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  ')',
  ']',
  '}',
  "'",
  '"',
]);

/** How every fenced web source starts: only a successful web tool result carries one. */
export const WEB_SOURCE_OPEN_TAG_START = '<web_source ';

/** The tool result that refuses an address nobody provided. It never repeats the address (it must not become "seen"). */
export const WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE =
  'web_fetch refused: this address did not come from the user, from a search result or from a page read earlier. Do not guess addresses. Use web_search to find the page, then fetch an address from its results.';

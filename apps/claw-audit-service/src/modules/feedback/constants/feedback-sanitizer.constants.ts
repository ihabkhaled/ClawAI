// Schemes that must never survive sanitisation, compared against the fully
// decoded and whitespace-stripped target so encoded and padded spellings of
// the same payload are caught too.
export const FEEDBACK_DANGEROUS_URL_SCHEMES: readonly string[] = [
  'javascript:',
  'data:',
  'vbscript:',
  'file:',
];

// The handful of named entities that can be used to disguise a scheme.
export const FEEDBACK_HTML_ENTITY_REPLACEMENTS: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
};

// Bounded so a deliberately self-referential encoding cannot spin the loop.
export const FEEDBACK_MAX_DECODE_PASSES = 5;

// A numeric entity past the last Unicode code point decodes to U+FFFD, as HTML
// and CommonMark decode it. String.fromCodePoint throws a RangeError on it, which
// turned `[a](&#x110000;)` in anonymous feedback into a server error.
export const FEEDBACK_MAX_CODE_POINT = 0x10_ff_ff;
export const FEEDBACK_REPLACEMENT_CHARACTER = String.fromCodePoint(0xff_fd);

// A search term shaped like FDB-000123 is an exact ticket-number lookup. Mongo
// tokenises the hyphen in a $text search, so `FDB` matched every ticket and a
// number search returned the whole table.
export const FEEDBACK_TICKET_NUMBER_PATTERN = /^FDB-\d{1,12}$/i;

export const MONGO_OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

/** Characters that mean something to a regular expression and must be matched literally. */
export const FEEDBACK_REGEX_SPECIALS_PATTERN = /[$()*+.?[\\\]^{|}]/g;

/** What the admin search box looks through, so a partial word or a reporter address matches. */
export const FEEDBACK_ADMIN_SEARCH_FIELDS = [
  'ticketNumber',
  'title',
  'reporterEmail',
  'reporterName',
  'searchText',
] as const;

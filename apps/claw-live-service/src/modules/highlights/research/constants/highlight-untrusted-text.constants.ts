// Cleaning limits for text Highlight Studio did not write: speech, frames, web pages, model replies
// and what the user typed. research/ owns them; analysis/ imports them.

/** Raw input read beyond the wanted length, so removing links does not leave a short result. */
export const HIGHLIGHT_UNTRUSTED_SCAN_SLACK_CHARS = 4_000;

/**
 * Format characters: bidi controls, zero-width space, BOM and the Unicode "tag" block that can
 * hide instructions in plain-looking text.
 */
export const HIGHLIGHT_FORMAT_PATTERN = /\p{Cf}/gu;
/** The two joiners are kept: Persian, Indic scripts and emoji are written with them. */
export const HIGHLIGHT_KEPT_FORMAT_CHARS: ReadonlySet<string> = new Set(['\u200C', '\u200D']);
/** Control characters, newlines and tabs included: cleaned text is always one line. */
export const HIGHLIGHT_CONTROL_PATTERN = /\p{Cc}/gu;
export const HIGHLIGHT_SPACE_RUN_PATTERN = /\s+/gu;

/** A run of URL characters. One character class with one repeat, so the scan stays linear. */
export const HIGHLIGHT_URL_RUN_PATTERN = /[A-Za-z0-9._~:/?#@%&=+-]+/gu;
export const HIGHLIGHT_HOST_LABEL_PATTERN = /^[A-Za-z0-9-]{1,63}$/u;
export const HIGHLIGHT_TLD_PATTERN = /^[A-Za-z]{2,24}$/u;
export const HIGHLIGHT_NUMERIC_LABEL_PATTERN = /^\d{1,3}$/u;
/**
 * What may glue other text to a host inside one run (`site:evil.com`, `a_evil.com`,
 * `x..evil.com`): every piece is checked, so a prefix cannot hide an address.
 */
export const HIGHLIGHT_HOST_SEPARATOR_PATTERN = /[?#:@=&%~+_]|\.{2,}/u;
export const HIGHLIGHT_IPV4_LABELS = 4;
/** A longer run is not split into labels; it is dropped when it holds a dot and a slash. */
export const HIGHLIGHT_URL_RUN_MAX_CHARS = 2_048;
/** Sentence punctuation that may hug a bare domain ("go to evil.com."). */
export const HIGHLIGHT_RUN_EDGE_CHARS = '.:?#%&=+~-_';

/**
 * Endings that make a bare `name.ending` a web address. `.js`, `.py` or `.mp4` are file names and
 * stay. A host followed by a path is dropped whatever its ending is.
 */
export const HIGHLIGHT_WEB_TLDS: ReadonlySet<string> = new Set(
  (
    'com net org io gg tv ly me co ai app dev xyz info biz ru cn de uk fr es it nl br jp kr in ir ' +
    'sa ae eg tr pl se no fi dk ch at be cz gr pt ro ua th vn id my sg hk tw au nz ca us mx ar cl ' +
    'za ng ke top site online store shop live link click zip mov cc ws to sh so gl im is su tk ml ' +
    'ga cf gq pw edu gov mil int pro name mobi page blog news world today fun club vip win bet'
  ).split(' '),
);

/** Removed from text that sits outside a data block, so it can never form a tag or delimiter. */
export const HIGHLIGHT_ANGLE_PATTERN = /[<>]/gu;

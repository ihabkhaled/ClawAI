/**
 * Rules for "which way does this block of text read?".
 *
 * `dir="auto"` alone is not enough: it only looks at the first strong
 * character, so an Arabic sentence that opens with a brand name ("Epic …")
 * would be laid out left to right.
 */

/** Every letter in any script. Digits, punctuation and marks are not strong. */
export const STRONG_LETTER_PATTERN = /\p{L}/gu;

/**
 * Right-to-left scripts, by Unicode script property: Arabic (Persian and Urdu
 * letters and presentation forms included), Hebrew (presentation forms too),
 * and the smaller RTL scripts. Only ever tested against a single character
 * already known to be a letter.
 */
export const RTL_CHARACTER_PATTERN =
  /[\p{Script_Extensions=Arabic}\p{Script_Extensions=Hebrew}\p{Script_Extensions=Syriac}\p{Script_Extensions=Thaana}\p{Script_Extensions=Nko}\p{Script_Extensions=Samaritan}\p{Script_Extensions=Mandaic}\p{Script_Extensions=Adlam}\p{Script_Extensions=Hanifi_Rohingya}]/u;

/** At or above this share of RTL letters a block reads right to left. */
export const RTL_LETTER_SHARE_THRESHOLD = 0.3;

/**
 * Text that must not vote on a block's direction: inline code written with
 * backticks (plain-text surfaces) and bare URLs. The URL class is printable
 * ASCII only, so it stops at the first Arabic or Hebrew character.
 */
export const DIRECTION_IGNORED_TEXT_PATTERN = /`[^`\n]*`|(?:https?:\/\/|www\.)[!-~]+/g;

/** A line that opens or closes a fenced code block in unrendered markdown. */
export const CODE_FENCE_LINE_PATTERN = /^\s*(?:```|~~~)/;

/** Always left to right, and their text never votes on a parent's direction. */
export const BIDI_CODE_TAGS: ReadonlySet<string> = new Set(['code', 'pre']);

/** Isolated left to right when they hold no RTL letter (links, keys, [1]). */
export const BIDI_ISOLATE_TAGS: ReadonlySet<string> = new Set(['a', 'kbd']);

/** Elements that get a direction computed from their own text. */
export const BIDI_BLOCK_TAGS: ReadonlySet<string> = new Set([
  'p',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'table',
  'th',
  'td',
  'details',
  'summary',
]);

/** Lists decide which side the markers sit on. */
export const BIDI_LIST_TAGS: ReadonlySet<string> = new Set(['ul', 'ol']);

/**
 * Children of a list item that cannot go inside an inline `<bdi>` wrapper: the
 * block elements, and the GFM task checkbox, which belongs beside the marker.
 */
export const BIDI_UNWRAPPABLE_TAGS: ReadonlySet<string> = new Set([
  'ul',
  'ol',
  'p',
  'pre',
  'blockquote',
  'table',
  'details',
  'div',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'input',
]);

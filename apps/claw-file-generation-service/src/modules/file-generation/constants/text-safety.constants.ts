/**
 * Invisible characters that reorder or hide text: bidi marks, embeddings and isolates, zero-width
 * space and word joiners, and the BOM. ZWNJ and ZWJ (U+200C, U+200D) stay: Persian and Indic
 * words need them.
 */
export const BIDI_AND_HIDDEN_CHARS =
  /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;

/** Names Windows cannot create, with or without an extension. */
export const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/iu;

/** Characters that end a Windows file name and are dropped by it. */
export const TRAILING_DOT_OR_SPACE_CHARS = '. ';

export const UTF8_BOM = '\uFEFF';

/** A character that draws something: not a space, a control or an invisible mark (zero width, direction). */
export const VISIBLE_CHARACTER = /[^\s\p{Cc}\p{Cf}]/u;

/** Any character outside ASCII. */
export const NON_ASCII = /[^\p{ASCII}]/u;

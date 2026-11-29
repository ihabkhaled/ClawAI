/** Code units of one transcript line that are read at all; checked before any other work. */
export const HIGHLIGHT_CAPTION_LINE_MAX_CHARS = 2000;
/** Transcript lines of one clip. */
export const HIGHLIGHT_CAPTION_MAX_LINES = 600;
/**
 * Characters of one clip's captions; later speech is left out. Three minutes of fast speech is
 * about 4,000, and this bounds the wrapping work whatever the transcript holds.
 */
export const HIGHLIGHT_CAPTION_MAX_CLIP_CHARS = 20_000;
/** Cues of one burned or downloaded caption track. */
export const HIGHLIGHT_CAPTION_MAX_CUES = 800;
export const HIGHLIGHT_CAPTION_LINES_PER_CUE = 2;
/** A transcript line overlapping the clip for less than this is left out. */
export const HIGHLIGHT_CAPTION_MIN_PHRASE_MS = 120;

// Every pattern below is one character class (or a fixed repeat of one), so each runs in linear
// time. They run on at most HIGHLIGHT_CAPTION_LINE_MAX_CHARS characters.

/** Control characters and the line and paragraph separators: none may start a new ASS or SRT line. */
export const HIGHLIGHT_CAPTION_CONTROL_PATTERN = /[\p{Cc}\u2028\u2029]/gu;
/**
 * Invisible format characters (bidirectional marks, embeddings, overrides and isolates, the byte
 * order mark, tag characters) and lone surrogates. The zero-width non-joiner and joiner stay:
 * Persian and Hindi need them.
 */
export const HIGHLIGHT_CAPTION_FORMAT_PATTERN = /(?![\u200C\u200D])[\p{Cf}\p{Cs}]/gu;
/** Emoji pictures: colour fonts are not rendered reliably by libass. */
export const HIGHLIGHT_CAPTION_EMOJI_PATTERN = /\p{Emoji_Presentation}/gu;
/** What is left of an emoji: the keycap mark and the variation selector. */
export const HIGHLIGHT_CAPTION_EMOJI_LEFTOVERS: readonly string[] = ['\u20E3', '\uFE0F'];
/** A pile of combining marks on one character keeps the first four. */
export const HIGHLIGHT_CAPTION_MARK_PILE_PATTERN = /(\p{M}{4})\p{M}+/gu;
export const HIGHLIGHT_CAPTION_SPACE_PATTERN = /\s+/gu;
/**
 * The characters ASS or SubRip could read as syntax, each replaced by one that neither does:
 * `{...}` is an ASS override block, `\` starts `\N`, `\h` and every override tag, and `<...>` is
 * SubRip styling (and `-->` its timing arrow). The replacements are characters every caption font
 * has: full-width look-alikes were drawn as empty boxes.
 */
export const HIGHLIGHT_CAPTION_SYNTAX_REPLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  ['{', '('],
  ['}', ')'],
  ['\\', '/'],
  ['<', '\u2039'],
  ['>', '\u203A'],
];

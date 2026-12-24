import type { AssembleShape } from '@claw/shared-convert';

import { CaptionScript } from './assemble.enums';
import type { CaptionLayout, ScriptStyle } from './assemble.types';

/** Checked in this order: a text with kana is Japanese even when it holds Han letters. */
export const SCRIPT_PATTERNS: ReadonlyArray<readonly [CaptionScript, RegExp]> = [
  [CaptionScript.KANA, /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  [CaptionScript.HANGUL, /\p{Script=Hangul}/u],
  [CaptionScript.HAN, /\p{Script=Han}/u],
  [CaptionScript.ARABIC, /\p{Script=Arabic}/u],
  [CaptionScript.HEBREW, /\p{Script=Hebrew}/u],
  [CaptionScript.DEVANAGARI, /\p{Script=Devanagari}/u],
  [CaptionScript.THAI, /\p{Script=Thai}/u],
];

const DEFAULT_LIMITS = { portrait: 26, landscape: 42 };

/** Fonts are the Noto families the worker image installs; fontconfig falls back for the rest. */
export const SCRIPT_STYLES: Readonly<Record<CaptionScript, ScriptStyle>> = {
  [CaptionScript.LATIN]: {
    font: 'Noto Sans',
    fontScale: 1,
    isRightToLeft: false,
    isUnspaced: false,
    wordLocale: 'en',
    limits: DEFAULT_LIMITS,
  },
  // Noto Sans Arabic has a tall line, so its letters came out a quarter smaller at the same size.
  [CaptionScript.ARABIC]: {
    font: 'Noto Sans Arabic',
    fontScale: 1.3,
    isRightToLeft: true,
    isUnspaced: false,
    wordLocale: 'ar',
    limits: { portrait: 28, landscape: 44 },
  },
  [CaptionScript.HEBREW]: {
    font: 'Noto Sans Hebrew',
    fontScale: 1,
    isRightToLeft: true,
    isUnspaced: false,
    wordLocale: 'he',
    limits: DEFAULT_LIMITS,
  },
  [CaptionScript.DEVANAGARI]: {
    font: 'Noto Sans Devanagari',
    fontScale: 1,
    isRightToLeft: false,
    isUnspaced: false,
    wordLocale: 'hi',
    limits: { portrait: 24, landscape: 38 },
  },
  [CaptionScript.THAI]: {
    font: 'Noto Sans Thai',
    fontScale: 1,
    isRightToLeft: false,
    isUnspaced: true,
    wordLocale: 'th',
    limits: { portrait: 24, landscape: 38 },
  },
  [CaptionScript.KANA]: {
    font: 'Noto Sans CJK JP',
    fontScale: 1,
    isRightToLeft: false,
    isUnspaced: true,
    wordLocale: 'ja',
    limits: { portrait: 14, landscape: 22 },
  },
  [CaptionScript.HANGUL]: {
    font: 'Noto Sans CJK KR',
    fontScale: 1,
    isRightToLeft: false,
    isUnspaced: false,
    wordLocale: 'ko',
    limits: { portrait: 14, landscape: 22 },
  },
  [CaptionScript.HAN]: {
    font: 'Noto Sans CJK SC',
    fontScale: 1,
    isRightToLeft: false,
    isUnspaced: true,
    wordLocale: 'zh',
    limits: { portrait: 14, landscape: 22 },
  },
};

/**
 * Sizes and margins as shares of the frame: the font size of the short side, margins of the width
 * (left, right) and of the height (bottom). Tall pictures keep clear of the platform buttons at the
 * bottom and right; these are assumed safe areas, not published ones.
 */
export const CAPTION_LAYOUTS: Readonly<Record<AssembleShape, CaptionLayout>> = {
  '9:16': {
    fontShare: 0.056,
    marginLeftShare: 0.06,
    marginRightShare: 0.12,
    marginBottomShare: 0.22,
  },
  '1:1': {
    fontShare: 0.056,
    marginLeftShare: 0.07,
    marginRightShare: 0.07,
    marginBottomShare: 0.1,
  },
  '16:9': {
    fontShare: 0.062,
    marginLeftShare: 0.08,
    marginRightShare: 0.08,
    marginBottomShare: 0.07,
  },
};
/** The outline is this share of the short side (3 px at 1080). */
export const CAPTION_OUTLINE_SHARE = 3 / 1080;

// invariant(security): the longest text read from one caption before any other work; the schema holds it lower still
export const CAPTION_READ_MAX_CHARS = 2000;
/** Right-to-left mark in front of every right-to-left line, so a leading Latin name cannot flip it. */
export const RTL_MARK = '\u200F';
/** ASS: -1 lets libass detect each line's direction; 1 is its default charset. */
export const ENCODING_AUTO_DIRECTION = -1;
export const ENCODING_DEFAULT = 1;
export const ASS_LINE_BREAK = String.raw`\N`;
export const ASS_FORMAT_STYLE =
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
export const ASS_FORMAT_EVENT =
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text';

// Every pattern below is one character class (or a fixed repeat of one): linear time on bounded text.
/** Control characters and line or paragraph separators: none may start a new ASS line. */
export const CONTROL_PATTERN = /[\p{Cc}\u2028\u2029]/gu;
/** Invisible format characters and lone surrogates; the joiner and non-joiner stay (Persian, Hindi). */
export const FORMAT_PATTERN = /(?![\u200C\u200D])[\p{Cf}\p{Cs}]/gu;
/** Colour emoji are not drawn reliably by libass. */
export const EMOJI_PATTERN = /\p{Emoji_Presentation}/gu;
export const EMOJI_LEFTOVERS: readonly string[] = ['\u20E3', '\uFE0F'];
/** A pile of combining marks on one character keeps the first four. */
export const MARK_PILE_PATTERN = /(\p{M}{4})\p{M}+/gu;
export const SPACE_PATTERN = /\s+/gu;
/**
 * What ASS could read as syntax, each replaced by a character that neither it nor any caption font
 * lacks: `{...}` is an override block and `\` starts `\N` and every tag.
 */
export const SYNTAX_REPLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  ['{', '('],
  ['}', ')'],
  ['\\', '/'],
];

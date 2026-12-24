import { MOTION_SCENE_KINDS, MOTION_SHAPES, MOTION_STYLE_IDS } from '@claw/shared-convert';

import { ScriptKind } from './scene.enums';

// One list for the schema, the drawer and the joiner: `@claw/shared-convert`.
export const SCENE_KINDS = MOTION_SCENE_KINDS;
export const SCENE_STYLES = MOTION_STYLE_IDS;
export const SCENE_SHAPES = MOTION_SHAPES;

/** The scene kinds that leave room for an illustration beside their words. */
export const ART_KINDS: ReadonlySet<string> = new Set([
  'title',
  'text',
  'quote',
  'list',
  'steps',
  'number',
  'end',
]);

export const FRAME_LONG_SIDE_RATIO = 16 / 9;
export const FRAME_UNITS = 100;
export const MARGIN_UNITS = 7;

// invariant(safety): a model's text is cut here so a hostile spec cannot make wrapping slow.
export const MAX_DRAWN_TEXT_CHARS = 2000;
// invariant(math): more rows than this cannot be read in a scene of a few seconds.
export const MAX_ROWS = 8;
// invariant(math): the steps rail and the compare columns stay readable only up to this many rows.
export const MAX_STEP_ROWS = 6;
// invariant(math): more bars, points or slices than this are unreadable at 480p.
export const MAX_CHART_POINTS = 12;

// invariant(math): the smallest share of the short side that is still readable at 480p
export const MIN_TEXT_UNITS = 2.4;
export const SHRINK_STEP = 0.9;
export const ELLIPSIS = '…';
export const TEXT_SAFETY = 1.04;
export const BOLD_WEIGHT = 700;
export const BOLD_WIDENING = 1.07;
export const LINE_HEIGHT_HEADING = 1.18;
export const LINE_HEIGHT_BODY = 1.34;
export const ASCENT = 0.82;

export const RTL_LANGUAGES: ReadonlySet<string> = new Set([
  'ar',
  'he',
  'iw',
  'fa',
  'ur',
  'ps',
  'sd',
  'ug',
  'yi',
  'dv',
  'ckb',
]);

export const TRADITIONAL_HAN_TAGS: readonly string[] = ['tw', 'hk', 'mo', 'hant'];

export const FULL_WIDTH = 1;
export const EMOJI_WIDTH = 1.25;
export const LATIN_WIDTHS = {
  space: 0.3,
  narrow: 0.3,
  digit: 0.58,
  upper: 0.67,
  wide: 0.9,
  other: 0.56,
} as const;
export const NARROW_LETTERS = "iljtfI.,:;'|!";
export const WIDE_LETTERS = 'mwMW@%';

export const SCRIPT_WIDTHS: ReadonlyMap<ScriptKind, number> = new Map([
  [ScriptKind.ARABIC, 0.56],
  [ScriptKind.HEBREW, 0.56],
  [ScriptKind.INDIC, 0.66],
  [ScriptKind.THAI, 0.58],
  [ScriptKind.OTHER, 0.62],
]);

export const NO_LINE_START = new Set([
  ...'!%),.:;?]}¢°·»›‰’”‥…、。，．：；！？）］｝〕〉》」』】ー々〜ゝゞヽヾ・',
]);
export const NO_LINE_END = new Set([...'([{«‹‘“（［｛〔〈《「『【']);
export const HYPHENS = new Set(['-', '‐', '–', '—']);

export const FONT_SANS = 'Noto Sans';
export const FONT_SERIF = 'Noto Serif';
export const FONT_MONO = 'Noto Sans Mono';
export const FONT_ARABIC_SANS = 'Noto Sans Arabic';
export const FONT_ARABIC_SERIF = 'Noto Naskh Arabic';
export const FONT_HEBREW = 'Noto Sans Hebrew';
export const FONT_INDIC = 'Noto Sans Devanagari';
export const FONT_THAI = 'Noto Sans Thai';
export const CJK_SANS = 'Noto Sans CJK';
export const CJK_SERIF = 'Noto Serif CJK';
export const CJK_VARIANTS = { han: 'SC', traditional: 'TC', kana: 'JP', hangul: 'KR' } as const;

export const SCRIPT_TESTS: readonly (readonly [ScriptKind, RegExp])[] = [
  [ScriptKind.ARABIC, /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u],
  [ScriptKind.HEBREW, /\p{Script=Hebrew}/u],
  [
    ScriptKind.INDIC,
    /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}]/u,
  ],
  [ScriptKind.THAI, /\p{Script=Thai}/u],
  [ScriptKind.HAN, /\p{Script=Han}/u],
  [ScriptKind.KANA, /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  [ScriptKind.HANGUL, /\p{Script=Hangul}/u],
  [ScriptKind.LATIN, /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u],
  [ScriptKind.EMOJI, /\p{Extended_Pictographic}/u],
];

export const COMPLEX_SCRIPTS: ReadonlySet<ScriptKind> = new Set([
  ScriptKind.ARABIC,
  ScriptKind.HEBREW,
  ScriptKind.INDIC,
  ScriptKind.THAI,
]);

export const BREAKING_SCRIPTS: ReadonlySet<ScriptKind> = new Set([
  ScriptKind.HAN,
  ScriptKind.KANA,
  ScriptKind.THAI,
]);

export const LETTER_SCRIPTS: ReadonlySet<ScriptKind> = new Set([
  ScriptKind.LATIN,
  ScriptKind.ARABIC,
  ScriptKind.HEBREW,
  ScriptKind.INDIC,
  ScriptKind.THAI,
  ScriptKind.HAN,
  ScriptKind.KANA,
  ScriptKind.HANGUL,
]);

// invariant(math): Noto Sans mono glyphs are 0.6 em wide, a little more is kept for the safety margin
export const MONO_WIDTH = 0.62;

/** Code points of the digit zero in each system, and how many digits each has. */
export const DIGIT_ZEROES = { latn: 0x30, arab: 0x660, arabext: 0x6f0 } as const;
export const DIGIT_RUNS = 10;
export const ANY_DIGIT = /[0-9\u0660-\u0669\u06F0-\u06F9]/gu;
export const DIGIT_GROUP =
  /(?<=[0-9\u0660-\u0669\u06F0-\u06F9])[.,](?=[0-9\u0660-\u0669\u06F0-\u06F9])/gu;
/** The Arabic decimal and thousands marks. */
export const GROUP_MARKS: ReadonlyMap<string, string> = new Map([
  ['.', '\u066B'],
  [',', '\u066C'],
]);
/** Languages whose own digits are used when the video's text has no digit to follow. */
export const DIGIT_LANGUAGE_DEFAULTS: ReadonlyMap<string, 'arab' | 'arabext'> = new Map([
  ['ar', 'arab'],
  ['fa', 'arabext'],
]);

export const WHITE = '#ffffff';
export const SCRIM_COLOUR = '#05070d';

import { LimitUnit } from '../../../common/enums';
import { VisualCheck } from '../enums/visual.enum';

/** Drawing geometry in points: how a picture looks, not how much work it may take. */
export const CANVAS = { margin: 24, titleSize: 18, textSize: 11, noteSize: 9, gap: 36 } as const;

// invariant(unit): box geometry in points, tied to the text size above.
export const BOX = { minWidth: 90, maxWidth: 190, padding: 8, lineHeight: 1.55 } as const;

export const CHART = {
  width: 720,
  height: 420,
  axisWidth: 56,
  legendRow: 18,
  labelledValues: 30,
  axisLabels: 24,
  labelRow: 16,
} as const;

/** From here the numbers of an axis are written short: 20M. */
export const AXIS_SHORT_FROM = 10_000_000;

/** Arrows: between two boxes side by side, around a box and back, and what stays free of a label. */
export const ARROW = { lane: 24, loop: 18, bare: 30 } as const;

export const PALETTE: readonly string[] = [
  '#4c78a8',
  '#f58518',
  '#54a24b',
  '#e45756',
  '#72b7b2',
  '#b279a2',
  '#eeca3b',
  '#9d755d',
  '#ff9da6',
  '#bab0ac',
  '#2f4b7c',
  '#86bc25',
];

export const COLORS = {
  background: '#ffffff',
  text: '#1b1f24',
  ink: '#000000',
  muted: '#667085',
  line: '#667085',
  grid: '#e4e7ec',
  nodeFill: '#eef4ff',
  nodeStroke: '#4c78a8',
} as const;

/** The image ships Noto; the rest let a developer machine draw the same scripts. */
export const VISUAL_FONTS: readonly string[] = [
  'Noto Sans',
  'Noto Sans Arabic',
  'Noto Sans Hebrew',
  'Noto Sans Devanagari',
  'Noto Sans Bengali',
  'Noto Sans Tamil',
  'Noto Sans Thai',
  'Noto Sans CJK SC',
  'Noto Sans CJK JP',
  'Segoe UI',
  'Arial',
  'Nirmala UI',
  'Leelawadee UI',
  'Microsoft YaHei',
  'Yu Gothic',
  'Malgun Gothic',
];

export const VISUAL_FONT_DIRECTORIES: readonly string[] = ['/usr/share/fonts', 'C:/Windows/Fonts'];

export const RTL_PATTERN = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
export const LETTER_PATTERN = /\p{L}/u;
export const WIDE_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** Colour emoji has no font in the image and would print as an empty box. */
// Flat alternation: the linter misreads the braces of \u{...} as repetition.
// oxlint-disable-next-line security/detect-unsafe-regex
export const EMOJI_PATTERN = /\p{Extended_Pictographic}|\u{FE0F}|[\u{1F1E6}-\u{1F1FF}]/gu;
export const EMOJI_EXEMPT = /[©®™]/u;
/** The unit of a size limit, where the app has a word for it. */
export const LIMIT_UNITS: ReadonlyMap<VisualCheck, LimitUnit> = new Map([
  [VisualCheck.SPEC_BYTES, LimitUnit.BYTES],
  [VisualCheck.DATA_BYTES, LimitUnit.BYTES],
  [VisualCheck.OUTPUT_BYTES, LimitUnit.BYTES],
  [VisualCheck.LABEL_CHARS, LimitUnit.CHARACTERS],
  [VisualCheck.ROWS, LimitUnit.ROWS],
]);
/** A run with no break point, long enough to push out of its box. */
export const UNBROKEN_RUN = /[^\s\p{Script=Arabic}]{24}(?=[^\s])/gu;

/** Digit blocks whose ten characters are read as 0-9 in data cells. */
export const DIGIT_ZEROS: readonly number[] = [
  0x0660, 0x06f0, 0x0966, 0x09e6, 0x0be6, 0x0e50, 0xff10,
];

/** Languages that write 1.234,5: used only when neither the column nor the file says. */
export const DECIMAL_COMMA_LANGUAGES: ReadonlySet<string> = new Set([
  'de',
  'es',
  'fr',
  'it',
  'nl',
  'pl',
  'pt',
  'ru',
  'tr',
]);

/** Anything a picture file must never carry. */
export const SVG_FORBIDDEN =
  /<\s*(?:script|foreignObject|image|iframe|!DOCTYPE|!ENTITY)|\son[a-z]+\s*=|href\s*=\s*"(?!#)|url\(\s*(?!#)/iu;

// invariant(unit): /proc reports a process's memory in kB
export const KB_PER_MB = 1024;

// invariant(unit): how often the parent looks at a render process's memory; the limit itself is a setting
export const MEMORY_POLL_MS = 200;

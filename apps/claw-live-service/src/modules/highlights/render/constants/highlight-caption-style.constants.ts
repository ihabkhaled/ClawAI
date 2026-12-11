import { HighlightRenditionAspect } from '@claw/shared-types';

import type {
  HighlightCaptionLayout,
  HighlightCaptionLineLimits,
} from '../types/highlight-caption.types';

/** The font of each caption language; every other one uses the default, with fontconfig fallback. */
export const HIGHLIGHT_CAPTION_DEFAULT_FONT = 'Noto Sans';
export const HIGHLIGHT_CAPTION_FONTS: Readonly<Record<string, string>> = {
  ar: 'Noto Sans Arabic',
  fa: 'Noto Sans Arabic',
  ur: 'Noto Sans Arabic',
  hi: 'Noto Sans Devanagari',
  th: 'Noto Sans Thai',
  ja: 'Noto Sans CJK JP',
  zh: 'Noto Sans CJK SC',
  ko: 'Noto Sans CJK KR',
};

/**
 * libass sizes a font by its line height. Noto Sans Arabic has a tall one, so at the same size its
 * letters came out about a quarter smaller than the others (golden frames, 2026-11-29).
 */
export const HIGHLIGHT_CAPTION_FONT_SCALES: Readonly<Record<string, number>> = {
  ar: 1.3,
  fa: 1.3,
  ur: 1.3,
};

/** Written right to left. */
export const HIGHLIGHT_CAPTION_RTL_LANGUAGES: ReadonlySet<string> = new Set([
  'ar',
  'fa',
  'he',
  'ur',
]);
/** Written without spaces between words: a line may break between any two words. */
export const HIGHLIGHT_CAPTION_UNSPACED_LANGUAGES: ReadonlySet<string> = new Set([
  'ja',
  'th',
  'zh',
]);

/** The most graphemes one line holds, portrait (and square) and landscape. */
export const HIGHLIGHT_CAPTION_LINE_LIMITS: Readonly<Record<string, HighlightCaptionLineLimits>> = {
  ar: { portrait: 28, landscape: 44 },
  fa: { portrait: 28, landscape: 44 },
  hi: { portrait: 24, landscape: 38 },
  th: { portrait: 24, landscape: 38 },
  ja: { portrait: 14, landscape: 22 },
  zh: { portrait: 14, landscape: 22 },
  ko: { portrait: 14, landscape: 22 },
};
export const HIGHLIGHT_CAPTION_DEFAULT_LINE_LIMITS: HighlightCaptionLineLimits = {
  portrait: 26,
  landscape: 42,
};

/**
 * Sizes and margins as shares of the frame: the font size of the short side, the margins of the
 * width (left, right) and the height (bottom). Portrait keeps clear of the platform buttons at the
 * bottom and right; these are assumed safe areas, not published ones.
 */
export const HIGHLIGHT_CAPTION_LAYOUTS: Readonly<
  Record<HighlightRenditionAspect, HighlightCaptionLayout>
> = {
  [HighlightRenditionAspect.PORTRAIT]: {
    fontShare: 0.056,
    marginLeftShare: 0.06,
    marginRightShare: 0.12,
    marginBottomShare: 0.22,
  },
  [HighlightRenditionAspect.SQUARE]: {
    fontShare: 0.056,
    marginLeftShare: 0.07,
    marginRightShare: 0.07,
    marginBottomShare: 0.1,
  },
  [HighlightRenditionAspect.LANDSCAPE]: {
    fontShare: 0.062,
    marginLeftShare: 0.08,
    marginRightShare: 0.08,
    marginBottomShare: 0.07,
  },
};
/** The outline is this share of the short side (3 px at 1080). */
export const HIGHLIGHT_CAPTION_OUTLINE_SHARE = 3 / 1080;

/** Right-to-left mark: put before every right-to-left line so a leading Latin name cannot flip it. */
export const HIGHLIGHT_CAPTION_RTL_MARK = '\u200F';
/** ASS: -1 lets libass detect each line's base direction; 1 is its default charset. */
export const HIGHLIGHT_CAPTION_ENCODING_AUTO_DIRECTION = -1;
export const HIGHLIGHT_CAPTION_ENCODING_DEFAULT = 1;
export const HIGHLIGHT_CAPTION_ASS_LINE_BREAK = String.raw`\N`;
export const HIGHLIGHT_CAPTION_ASS_FORMAT_STYLE =
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
export const HIGHLIGHT_CAPTION_ASS_FORMAT_EVENT =
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text';

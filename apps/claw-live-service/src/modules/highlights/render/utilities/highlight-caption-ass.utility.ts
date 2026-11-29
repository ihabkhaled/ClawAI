import {
  HIGHLIGHT_CAPTION_ASS_FORMAT_EVENT,
  HIGHLIGHT_CAPTION_ASS_FORMAT_STYLE,
  HIGHLIGHT_CAPTION_ASS_LINE_BREAK,
  HIGHLIGHT_CAPTION_DEFAULT_FONT,
  HIGHLIGHT_CAPTION_ENCODING_AUTO_DIRECTION,
  HIGHLIGHT_CAPTION_ENCODING_DEFAULT,
  HIGHLIGHT_CAPTION_FONT_SCALES,
  HIGHLIGHT_CAPTION_FONTS,
  HIGHLIGHT_CAPTION_LAYOUTS,
  HIGHLIGHT_CAPTION_OUTLINE_SHARE,
  HIGHLIGHT_CAPTION_RTL_LANGUAGES,
  HIGHLIGHT_CAPTION_RTL_MARK,
} from '../constants/highlight-caption-style.constants';
import type { HighlightAssInput, HighlightCaptionCue } from '../types/highlight-caption.types';

// Cue lines arrive cleaned by `highlightCaptionText`. Text only ever goes in the last field of a
// Dialogue line; styles, fonts and every other field come from constants and numbers.

export function highlightCaptionFont(language: string): string {
  return (
    new Map(Object.entries(HIGHLIGHT_CAPTION_FONTS)).get(language) ?? HIGHLIGHT_CAPTION_DEFAULT_FONT
  );
}

function highlightCaptionFontScale(language: string): number {
  return new Map(Object.entries(HIGHLIGHT_CAPTION_FONT_SCALES)).get(language) ?? 1;
}

function digits(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** `H:MM:SS.cc` */
function assTime(milliseconds: number): string {
  const centiseconds = Math.round(milliseconds / 10);
  const seconds = Math.floor(centiseconds / 100);
  return `${String(Math.floor(seconds / 3600))}:${digits(Math.floor(seconds / 60) % 60, 2)}:${digits(seconds % 60, 2)}.${digits(centiseconds % 100, 2)}`;
}

function styleLine(input: HighlightAssInput, rightToLeft: boolean): string {
  const { width, height } = input.frame;
  const layout = HIGHLIGHT_CAPTION_LAYOUTS[input.aspect];
  const shortSide = Math.min(width, height);
  const share = (value: number, of: number): string => String(Math.round(value * of));
  return [
    'Style: Caption',
    highlightCaptionFont(input.language),
    share(layout.fontShare * highlightCaptionFontScale(input.language), shortSide),
    ...['&H00FFFFFF', '&H00FFFFFF', '&H00000000', '&H64000000'],
    // Bold, italic, underline, strike-out, scale x and y, spacing, angle, border style.
    ...['-1', '0', '0', '0', '100', '100', '0', '0', '1'],
    share(HIGHLIGHT_CAPTION_OUTLINE_SHARE, shortSide),
    // Shadow, then bottom-centre alignment.
    ...['0', '2'],
    share(layout.marginLeftShare, width),
    share(layout.marginRightShare, width),
    share(layout.marginBottomShare, height),
    String(
      rightToLeft ? HIGHLIGHT_CAPTION_ENCODING_AUTO_DIRECTION : HIGHLIGHT_CAPTION_ENCODING_DEFAULT,
    ),
  ].join(',');
}

function eventLine(cue: HighlightCaptionCue, rightToLeft: boolean): string {
  const mark = rightToLeft ? HIGHLIGHT_CAPTION_RTL_MARK : '';
  const text = cue.lines.map((line) => `${mark}${line}`).join(HIGHLIGHT_CAPTION_ASS_LINE_BREAK);
  return `Dialogue: 0,${assTime(cue.startMs)},${assTime(cue.endMs)},Caption,,0,0,0,,${text}`;
}

/** The ASS document libass burns in. `WrapStyle: 2`: only our own line breaks are used. */
export function highlightAssDocument(input: HighlightAssInput): string {
  const rightToLeft = HIGHLIGHT_CAPTION_RTL_LANGUAGES.has(input.language);
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${String(input.frame.width)}`,
    `PlayResY: ${String(input.frame.height)}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    HIGHLIGHT_CAPTION_ASS_FORMAT_STYLE,
    styleLine(input, rightToLeft),
    '',
    '[Events]',
    HIGHLIGHT_CAPTION_ASS_FORMAT_EVENT,
    ...input.cues.map((cue) => eventLine(cue, rightToLeft)),
    '',
  ].join('\n');
}

/** `HH:MM:SS,mmm` */
function srtTime(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  return `${digits(Math.floor(seconds / 3600), 2)}:${digits(Math.floor(seconds / 60) % 60, 2)}:${digits(seconds % 60, 2)},${digits(Math.round(milliseconds) % 1000, 3)}`;
}

/** The SubRip file offered for download (UTF-8). */
export function highlightSrtDocument(cues: readonly HighlightCaptionCue[]): string {
  return cues
    .map(
      (cue, index) =>
        `${String(index + 1)}\n${srtTime(cue.startMs)} --> ${srtTime(cue.endMs)}\n${cue.lines.join('\n')}\n`,
    )
    .join('\n');
}

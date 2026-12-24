/* oxlint-disable security/detect-object-injection -- indexes are positions inside lists this file sized itself; keys come from closed tables */
import type { AssembleCaption, AssembleShape } from '@claw/shared-convert';

import type { CaptionScript } from './assemble.enums';
import type { CaptionCue, Frame } from './assemble.types';
import {
  ASS_FORMAT_EVENT,
  ASS_FORMAT_STYLE,
  ASS_LINE_BREAK,
  CAPTION_LAYOUTS,
  CAPTION_OUTLINE_SHARE,
  ENCODING_AUTO_DIRECTION,
  ENCODING_DEFAULT,
  RTL_MARK,
  SCRIPT_STYLES,
} from './assemble-caption.constants';
import { captionText, scriptOf } from './assemble-caption-text.utility';
import { wrapCaption } from './assemble-caption-wrap.utility';

// Text only ever goes in the last field of a Dialogue line, after `captionText` cleaned it. Styles,
// fonts and every other field come from constants and numbers.

function digits(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** `H:MM:SS.cc` */
function assTime(milliseconds: number): string {
  const centiseconds = Math.round(milliseconds / 10);
  const seconds = Math.floor(centiseconds / 100);
  return `${String(Math.floor(seconds / 3600))}:${digits(Math.floor(seconds / 60) % 60, 2)}:${digits(seconds % 60, 2)}.${digits(centiseconds % 100, 2)}`;
}

/**
 * The cues that will be drawn: clean text, wrapped for the shape, with its script. A caption with
 * nothing left after cleaning is left out, and a caption ending after the video is cut at its end.
 */
export function captionCues(
  captions: readonly AssembleCaption[],
  shape: AssembleShape,
  totalMs: number,
): CaptionCue[] {
  const isTall = shape !== '16:9';
  return captions.flatMap((caption) => {
    const text = captionText(caption.text);
    if (text === '') {
      return [];
    }
    const script = scriptOf(text);
    const style = SCRIPT_STYLES[script];
    const limit = isTall ? style.limits.portrait : style.limits.landscape;
    return [
      {
        startMs: caption.startMs,
        endMs: Math.min(caption.endMs, totalMs),
        script,
        lines: wrapCaption(text, style, limit),
      },
    ];
  });
}

function styleLine(script: CaptionScript, shape: AssembleShape, frame: Frame): string {
  const style = SCRIPT_STYLES[script];
  const layout = CAPTION_LAYOUTS[shape];
  const shortSide = Math.min(frame.width, frame.height);
  const share = (value: number, of: number): string => String(Math.round(value * of));
  return [
    `Style: ${script}`,
    style.font,
    share(layout.fontShare * style.fontScale, shortSide),
    ...['&H00FFFFFF', '&H00FFFFFF', '&H00000000', '&H64000000'],
    // Bold, italic, underline, strike-out, scale x and y, spacing, angle, border style.
    ...['-1', '0', '0', '0', '100', '100', '0', '0', '1'],
    share(CAPTION_OUTLINE_SHARE, shortSide),
    // Shadow, then bottom-centre alignment.
    ...['0', '2'],
    share(layout.marginLeftShare, frame.width),
    share(layout.marginRightShare, frame.width),
    share(layout.marginBottomShare, frame.height),
    String(style.isRightToLeft ? ENCODING_AUTO_DIRECTION : ENCODING_DEFAULT),
  ].join(',');
}

function eventLine(cue: CaptionCue): string {
  const mark = SCRIPT_STYLES[cue.script].isRightToLeft ? RTL_MARK : '';
  const text = cue.lines.map((line) => `${mark}${line}`).join(ASS_LINE_BREAK);
  return `Dialogue: 0,${assTime(cue.startMs)},${assTime(cue.endMs)},${cue.script},,0,0,0,,${text}`;
}

/** The ASS document libass burns in. `WrapStyle: 2`: only our own line breaks are used. */
export function assDocument(
  cues: readonly CaptionCue[],
  shape: AssembleShape,
  frame: Frame,
): string {
  const scripts = [...new Set(cues.map((cue) => cue.script))];
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${String(frame.width)}`,
    `PlayResY: ${String(frame.height)}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    ASS_FORMAT_STYLE,
    ...scripts.map((script) => styleLine(script, shape, frame)),
    '',
    '[Events]',
    ASS_FORMAT_EVENT,
    ...cues.map((cue) => eventLine(cue)),
    '',
  ].join('\n');
}

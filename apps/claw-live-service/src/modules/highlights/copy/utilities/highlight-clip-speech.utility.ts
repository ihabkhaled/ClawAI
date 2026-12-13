import { HIGHLIGHT_SPEECH_LINE_MAX_CHARS } from '../../contracts/constants/highlight-speech.constants';
import { highlightSpeechWithin } from '../../contracts/utilities/highlight-speech-window.utility';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import type { HighlightClipSpeechLine } from '../types/highlight-copy.types';

/**
 * What the clip itself says, line by line and cleaned: a line is trimmed to the clip's own seconds,
 * and one outside them is dropped BEFORE it is cleaned (cleaning every line of a six-hour video is
 * too slow). The copy prompt and the clip research read the clip's words through this one door.
 */
export function highlightClipSpokenLines(
  speech: readonly HighlightClipSpeechLine[],
  range: { startMs: number; endMs: number },
): string[] {
  return speech.flatMap((line) => {
    if (line.startMs >= range.endMs || line.endMs <= range.startMs) return [];
    const spoken = highlightSpeechWithin(
      {
        startMs: line.startMs,
        endMs: line.endMs,
        text: cleanHighlightText(line.text, HIGHLIGHT_SPEECH_LINE_MAX_CHARS),
      },
      range.startMs,
      range.endMs,
    );
    return spoken === null ? [] : [spoken.text];
  });
}

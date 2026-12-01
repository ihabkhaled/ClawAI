// The silences TRANSCRIBE measured, as places a cut can fall without chopping a word, whether or
// not a sentence ends there.

import { HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS } from '../constants/highlight-sentence.constants';
import { highlightPausesSchema } from '../schemas/highlight-pause.schema';
import type { HighlightPause, HighlightSpeechSegment } from '../types/highlight-speech.types';
import { splitHighlightRowsAtWordStops } from './highlight-word-stop.utility';

/**
 * Every measured pause of at least 300 ms, in time order. Pauses that touch or overlap are one: a
 * piece cut in the middle of a pause stores half of it on each side.
 */
export function highlightMeasuredPauses(
  segments: readonly HighlightSpeechSegment[],
): HighlightPause[] {
  const all = splitHighlightRowsAtWordStops(segments)
    .flatMap((segment) => {
      const parsed = highlightPausesSchema.safeParse(segment.pauses);
      return parsed.success ? parsed.data : [];
    })
    .sort((first, second) => first.startMs - second.startMs);
  const merged: HighlightPause[] = [];
  for (const pause of all) {
    const last = merged.at(-1);
    if (last !== undefined && pause.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, pause.endMs);
    } else {
      merged.push({ ...pause });
    }
  }
  return merged.filter((pause) => pause.endMs - pause.startMs >= HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS);
}

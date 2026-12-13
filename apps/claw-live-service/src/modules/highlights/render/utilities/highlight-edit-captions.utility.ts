import { baseLanguage } from '../../../../common/utilities/language.utility';
import { HIGHLIGHT_CAPTION_MIN_PHRASE_MS } from '../constants/highlight-caption-text.constants';
import { highlightCaptionDocumentSchema } from '../schemas/highlight-caption.schema';
import type { HighlightCaptionDocument } from '../types/highlight-caption.types';
import type { HighlightEditCaptionInput } from '../types/highlight-clip-edit.types';
import { highlightScreenPhrases } from './highlight-caption-script.utility';
import { highlightClipPhrases } from './highlight-caption-timing.utility';
import { highlightNativeCaptions } from './highlight-caption-translation.utility';

/**
 * The caption track of a re-cut. A translated track is moved to the new start (a part the first cut
 * did not have stays uncaptioned: a re-cut calls no model). Every other track is rebuilt from the
 * transcript for the new range.
 */
export function highlightEditCaptions(input: HighlightEditCaptionInput): HighlightCaptionDocument {
  const { cut, originalStartMs, lines, outputLanguage } = input;
  const stored = highlightCaptionDocumentSchema.safeParse(input.stored);
  if (stored.success && stored.data.translated) {
    const offset = cut.startMs - originalStartMs;
    const cues = stored.data.cues.flatMap((cue) => {
      const startMs = Math.max(0, cue.startMs - offset);
      const endMs = Math.min(cut.durationMs, cue.endMs - offset);
      return endMs - startMs < HIGHLIGHT_CAPTION_MIN_PHRASE_MS
        ? []
        : [{ startMs, endMs, text: cue.text }];
    });
    return { ...stored.data, cues };
  }
  const language = stored.success
    ? stored.data.language
    : (baseLanguage(outputLanguage) ?? outputLanguage);
  // No model runs for a re-cut, but the script screen and the short cues are pure.
  return highlightNativeCaptions(
    highlightScreenPhrases(highlightClipPhrases(lines, cut)).kept,
    language,
  );
}

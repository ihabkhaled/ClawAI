import { HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_MS } from '../constants/highlight-caption-correction.constants';
import { highlightHeardPiecesSchema } from '../schemas/highlight-clip-speech.schema';
import type { HighlightHeardPiece } from '../types/highlight-clip-speech.types';
import type { HighlightTranscriptLine } from '../types/highlight-render-records.types';
import type { HighlightCutRange } from '../types/highlight-render.types';

/**
 * The pieces a clip speech port heard as transcript lines, or null when there is nothing usable (an
 * unavailable port, an invalid answer, no piece with words): the stored transcript is used then.
 */
export function highlightHeardLines(
  pieces: readonly HighlightHeardPiece[] | null,
): HighlightTranscriptLine[] | null {
  const parsed = highlightHeardPiecesSchema.safeParse(pieces);
  if (!parsed.success) return null;
  const lines = parsed.data
    .filter((piece) => piece.endMs > piece.startMs && piece.text.trim() !== '')
    .map((piece) => ({
      startMs: piece.startMs,
      endMs: piece.endMs,
      text: piece.text,
      language: piece.language ?? null,
      pauses: piece.pauses,
      wordStops: piece.wordStops,
    }));
  return lines.length === 0 ? null : lines;
}

/** The range of the stored transcript read for a clip: the cut and the speech around it. */
export function highlightTranscriptRange(cut: HighlightCutRange): HighlightCutRange {
  const startMs = Math.max(0, cut.startMs - HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_MS);
  return {
    startMs,
    durationMs: cut.startMs - startMs + cut.durationMs + HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_MS,
  };
}

// A running clock speech-to-text writes is a fault of one chunk's audio. The chunk is heard in
// pieces, so its stamps are counted over all of them before any is taken out.

import type { HighlightTranscribedPiece } from '../types/highlight-analysis.types';
import {
  countHighlightClockStamps,
  stripHighlightClockStamps,
} from './highlight-clock-stamp.utility';

export function withoutHighlightClockStamps(
  pieces: readonly HighlightTranscribedPiece[],
): HighlightTranscribedPiece[] {
  const found = pieces.reduce((sum, piece) => sum + countHighlightClockStamps(piece.text), 0);
  return pieces.map((piece) => ({ ...piece, text: stripHighlightClockStamps(piece.text, found) }));
}

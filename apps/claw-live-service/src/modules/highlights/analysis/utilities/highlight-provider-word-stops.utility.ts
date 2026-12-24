// Where the full stops of a transcribed piece fall, read from the word times the speech vendor
// itself returned (gemini-transcribe-1, Groq Whisper). No CPU model and no extra call: the times
// arrive with the text. A piece the times do not fit is left as it was, for the aligner or, with
// none, the cutter's own estimate.

import type { TranscribeWord } from '../../../processing/types/processing.types';
import type { HighlightWordStop } from '../../contracts/types/highlight-speech.types';
import { HIGHLIGHT_DEFAULT_PROVIDER_WORD_MIN_MATCH_PERCENT } from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_NOT_SPOKEN_PATTERN,
  HIGHLIGHT_PROVIDER_WORD_LOOKAHEAD,
} from '../constants/highlight-word-timing.constants';
import type { HighlightTranscribedPiece } from '../types/highlight-analysis.types';
import type { HighlightWordTime } from '../types/highlight-word-timing.types';
import { highlightWordStopsOf, highlightWordTokens } from './highlight-word-timing.utility';

/** A word as it is heard: no case, no punctuation, one form of each letter. */
function spoken(text: string): string {
  return text.normalize('NFKC').toLowerCase().replaceAll(HIGHLIGHT_NOT_SPOKEN_PATTERN, '');
}

/**
 * The time of each token of the stored text, found in the vendor's list in order. A token with no
 * match gets none. Null when too few tokens were found for the times to be trusted on this piece.
 */
export function highlightProviderWordTimes(
  tokens: readonly string[],
  words: readonly TranscribeWord[],
  minMatchPercent = HIGHLIGHT_DEFAULT_PROVIDER_WORD_MIN_MATCH_PERCENT,
): (HighlightWordTime | null)[] | null {
  const heard = words.map((word) => spoken(word.text));
  const times: (HighlightWordTime | null)[] = [];
  let next = 0;
  let wanted = 0;
  let found = 0;
  for (const token of tokens) {
    const want = spoken(token);
    let time: HighlightWordTime | null = null;
    if (want !== '') {
      wanted += 1;
      const last = Math.min(heard.length, next + HIGHLIGHT_PROVIDER_WORD_LOOKAHEAD);
      for (let at = next; at < last; at += 1) {
        const word = words.at(at);
        if (heard.at(at) === want && word !== undefined && word.endMs >= word.startMs) {
          time = { startMs: word.startMs, endMs: word.endMs };
          next = at + 1;
          found += 1;
          break;
        }
      }
    }
    times.push(time);
  }
  return wanted > 0 && found * 100 >= wanted * minMatchPercent ? times : null;
}

/** The stops of one piece from the vendor's word times; none when they do not fit its text. */
export function highlightProviderWordStops(
  piece: HighlightTranscribedPiece,
  words: readonly TranscribeWord[],
  minMatchPercent?: number,
): HighlightWordStop[] {
  const tokens = highlightWordTokens(piece.text);
  const times = highlightProviderWordTimes(tokens, words, minMatchPercent);
  return times === null ? [] : highlightWordStopsOf(piece, tokens, times);
}

/**
 * Every piece that has vendor word times and a stop that fits gains its `wordStops`. A piece
 * without either comes back unchanged (the same object).
 */
export function withProviderWordStops(
  pieces: readonly HighlightTranscribedPiece[],
  wordsBySeq: ReadonlyMap<number, readonly TranscribeWord[]>,
  minMatchPercent?: number,
): HighlightTranscribedPiece[] {
  return pieces.map((piece) => {
    const words = wordsBySeq.get(piece.seq);
    if (words === undefined || words.length === 0) return piece;
    const wordStops = highlightProviderWordStops(piece, words, minMatchPercent);
    return wordStops.length === 0 ? piece : { ...piece, wordStops };
  });
}

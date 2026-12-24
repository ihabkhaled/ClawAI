import {
  SPEECH_SENTENCE_END_PATTERN,
  SPEECH_WHITESPACE_PATTERN,
} from '../constants/gemini-speech.constants';

function cutLongPiece(piece: string, limit: number): string[] {
  const parts: string[] = [];
  let rest = piece;
  while (rest.length > limit) {
    let cut = limit;
    while (cut > 0 && !SPEECH_WHITESPACE_PATTERN.test(rest.charAt(cut - 1))) {
      cut -= 1;
    }
    if (cut === 0) {
      cut = limit;
      const last = rest.charCodeAt(cut - 1);
      if (last >= 0xd800 && last <= 0xdbff) {
        cut -= 1;
      }
    }
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length > 0) {
    parts.push(rest);
  }
  return parts;
}

/**
 * Cuts text for speech at sentence ends, packing whole sentences into pieces of at most `limit`
 * characters. A single sentence longer than the limit is cut at whitespace, else at the limit.
 * No limit, or text that already fits, comes back whole. Joining the pieces gives the text back.
 */
export function splitSpeechText(text: string, limit: number | undefined): string[] {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1 || text.length <= limit) {
    return [text];
  }
  const pieces: string[] = [];
  let current = '';
  for (const sentence of text.match(SPEECH_SENTENCE_END_PATTERN) ?? [text]) {
    if (current.length + sentence.length <= limit) {
      current += sentence;
      continue;
    }
    if (current.trim().length > 0) {
      pieces.push(current);
    }
    current = '';
    if (sentence.length <= limit) {
      current = sentence;
      continue;
    }
    const cuts = cutLongPiece(sentence, limit);
    pieces.push(...cuts.slice(0, -1));
    current = cuts.at(-1) ?? '';
  }
  if (current.trim().length > 0) {
    pieces.push(current);
  }
  return pieces.length === 0 ? [text] : pieces;
}

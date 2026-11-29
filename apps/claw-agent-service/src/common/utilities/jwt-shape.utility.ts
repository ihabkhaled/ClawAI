import { JWT_HEADER_PREFIX } from '../constants/text-shape.constants';
import { isAsciiWordCode } from './ascii-class.utility';

/**
 * Whether `text` holds a JWT-shaped run: `eyJ`, then three `.`-separated
 * segments of `[A-Za-z0-9_-]`, the first going on past the `eyJ`. The same
 * answer as `/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(text)`.
 *
 * That pattern had no anchor: from every `eyJ` it scanned to the end of the
 * token looking for a dot, so a token of repeated `eyJ` cost the square of its
 * length (8.8 seconds at 200,000 characters). Every `eyJ` inside one token
 * reaches the same end and the same dot, so each token is scanned once.
 */
export function containsJwtShape(text: string): boolean {
  let from = 0;
  for (;;) {
    const start = text.indexOf(JWT_HEADER_PREFIX, from);
    if (start === -1) return false;
    const headerStart = start + JWT_HEADER_PREFIX.length;
    const headerEnd = segmentEnd(text, headerStart);
    if (headerEnd > headerStart && twoSegmentsFollow(text, headerEnd)) return true;
    from = headerEnd;
  }
}

/** `[A-Za-z0-9_-]` at `index`. */
function isSegmentCharacter(text: string, index: number): boolean {
  return isAsciiWordCode(text.charCodeAt(index)) || text.charAt(index) === '-';
}

/** The index after the run of segment characters that starts at `from`. */
function segmentEnd(text: string, from: number): number {
  let index = from;
  while (isSegmentCharacter(text, index)) index += 1;
  return index;
}

/** `\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]` starting at `dot`. */
function twoSegmentsFollow(text: string, dot: number): boolean {
  if (text.charAt(dot) !== '.') return false;
  const payloadEnd = segmentEnd(text, dot + 1);
  return (
    payloadEnd > dot + 1 &&
    text.charAt(payloadEnd) === '.' &&
    isSegmentCharacter(text, payloadEnd + 1)
  );
}

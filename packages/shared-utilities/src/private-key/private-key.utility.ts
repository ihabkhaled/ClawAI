import {
  PRIVATE_KEY_ARMOR_HEADER_PATTERN,
  PRIVATE_KEY_BEGIN_PATTERN,
  PRIVATE_KEY_END_PATTERN,
  PRIVATE_KEY_GAP_PATTERN,
  PRIVATE_KEY_LETTER_PATTERN,
  PRIVATE_KEY_MATERIAL_RUN_PATTERN,
  PRIVATE_KEY_MIN_TOKEN_CHARS,
  PRIVATE_KEY_NON_LETTER_PATTERN,
  PRIVATE_KEY_TOKEN_PATTERN,
} from './private-key.constants';
import type { PrivateKeySpan } from './private-key.types';

/** Where a sticky pattern that starts at `from` ends, or null when it does not match there. */
function stickyEnd(pattern: RegExp, text: string, from: number): number | null {
  pattern.lastIndex = from;
  return pattern.test(text) ? pattern.lastIndex : null;
}

function isKeyMaterial(token: string, afterMaterial: boolean): boolean {
  return (
    token.length >= PRIVATE_KEY_MIN_TOKEN_CHARS ||
    (afterMaterial &&
      PRIVATE_KEY_LETTER_PATTERN.test(token) &&
      PRIVATE_KEY_NON_LETTER_PATTERN.test(token))
  );
}

/**
 * Where the key material after a BEGIN line stops, for a block with no usable END line (a cut
 * paste). It stops at the first word that is not key material, so the prose after it stays.
 */
function materialEnd(text: string, headerEnd: number): number {
  let end = headerEnd;
  let cursor = headerEnd;
  for (;;) {
    cursor = stickyEnd(PRIVATE_KEY_GAP_PATTERN, text, cursor) ?? cursor;
    const afterHeader = stickyEnd(PRIVATE_KEY_ARMOR_HEADER_PATTERN, text, cursor);
    if (afterHeader !== null) {
      cursor = afterHeader;
      continue;
    }
    const tokenEnd = stickyEnd(PRIVATE_KEY_TOKEN_PATTERN, text, cursor);
    if (tokenEnd === null || !isKeyMaterial(text.slice(cursor, tokenEnd), end > headerEnd)) {
      return end;
    }
    end = tokenEnd;
    cursor = tokenEnd;
  }
}

/**
 * Every private key block: from its BEGIN line through its END line, or, with no END line,
 * through the key material that follows. A lone BEGIN line is still a span. Anything that hides
 * a key hides the whole span, never the BEGIN line alone.
 *
 * Linear: the END lines are read once and walked with one pointer, a block is only paired with
 * an END that comes before the next BEGIN, and no span reaches past the next BEGIN, so no part
 * of the text is scanned for two blocks.
 */
export function findPrivateKeySpans(text: string): PrivateKeySpan[] {
  const begins = [...text.matchAll(PRIVATE_KEY_BEGIN_PATTERN)];
  const ends = [...text.matchAll(PRIVATE_KEY_END_PATTERN)];
  let next = 0;
  return begins.map((begin, index) => {
    const headerEnd = begin.index + begin[0].length;
    const limit = begins.at(index + 1)?.index ?? text.length;
    while ((ends.at(next)?.index ?? text.length) < headerEnd) {
      next += 1;
    }
    const footer = ends.at(next);
    const isBlock =
      footer !== undefined &&
      footer.index < limit &&
      PRIVATE_KEY_MATERIAL_RUN_PATTERN.test(text.slice(headerEnd, footer.index));
    const end = isBlock ? footer.index + footer[0].length : materialEnd(text, headerEnd);
    return { start: begin.index, end: Math.min(end, limit) };
  });
}
